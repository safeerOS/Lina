/**
 * Domov: klici, ki jih je sprejela Lina, vidni BREZ drsenja (lastnik 23. 11. 2026). Kartica »Zadnji klici« je ena od stirih kartic
 * pregleda (skica lastnika 20. 12. 2026), ni v izbiri oken (stara shranjena izbira je ne skrije) in ima povezavo »Vsi klici«.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { t } from "./besedila.ts";
import { kliciZaPrikaz } from "./imenik.ts";
import { NAJVEC_ZADNJIH_KLICEV, NAJVEC_ZNAKOV_POVZETKA, VSA_OKNA, zadnjiKliciDomov, type VrsticaKlica } from "../../components/lina2/domov-izbira.ts";

const TU = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "components", "lina2");

function klic(i: number, kaj = `povzetek ${i}`): VrsticaKlica {
  return { sid: `CA${i}`, kdaj: `2026-11-23T0${i}:00:00.000Z`, ime: i % 2 ? `Stranka ${i}` : "", telefon: `+38640111${100 + i}`, kaj, zakljucen: true };
}

test("zadnjiKliciDomov: najvec NAJVEC_ZADNJIH_KLICEV (3-5), vrstni red ohranjen", () => {
  assert.ok(NAJVEC_ZADNJIH_KLICEV >= 3 && NAJVEC_ZADNJIH_KLICEV <= 5);
  const vrstice = zadnjiKliciDomov([1, 2, 3, 4, 5, 6].map((i) => klic(i)));
  assert.deepEqual(vrstice.map((v) => v.sid), ["CA1", "CA2", "CA3", "CA4"].slice(0, NAJVEC_ZADNJIH_KLICEV));
  assert.deepEqual(zadnjiKliciDomov([]), []);
});

test("zadnjiKliciDomov: povzetek v eni kratki vrstici", () => {
  const dolg = `Narocilo  dveh\nmiz ${"iz hrasta ".repeat(20)}`;
  const [v] = zadnjiKliciDomov([klic(1, dolg)]);
  assert.ok(v!.kaj.length <= NAJVEC_ZNAKOV_POVZETKA);
  assert.ok(v!.kaj.endsWith("…"));
  assert.ok(!/\s{2}|\n/.test(v!.kaj));
  assert.equal(zadnjiKliciDomov([klic(2, "kratko")])[0]!.kaj, "kratko");
});

test("vir je kliciZaPrikaz: brez vaj, najnovejsi prvi, ime iz imenika", () => {
  const klici = [
    { callSid: "CAstar", updatedAt: "2026-11-22T10:00:00.000Z", order: { phone: "+38641000001" }, from: "+38641000001", status: "zakljucen", transcript: [] },
    { callSid: "CAvaja", updatedAt: "2026-11-23T11:00:00.000Z", order: {}, from: "+38641000009", status: "zakljucen", vaja: true, transcript: [] },
    { callSid: "CAnov", updatedAt: "2026-11-23T10:00:00.000Z", order: { phone: "+38641000002" }, from: "+38641000002", status: "v-teku", transcript: [] },
  ];
  const imenik = [{ id: "s1", ime: "Ana Novak", telefon: "+38641000002", opomba: "" }];
  const vrstice = zadnjiKliciDomov(kliciZaPrikaz(klici as never, imenik));
  assert.deepEqual(vrstice.map((v) => v.sid), ["CAnov", "CAstar"]);
  assert.equal(vrstice[0]!.ime, "Ana Novak");
  assert.equal(vrstice[0]!.zakljucen, false);
});

// Skica lastnika 20. 12. 2026: Domov je mreza stirih kartic (Čaka tebe, Lina dela, Današnji koledar, Zadnji klici) ob klepetu. Zahteva
// iz 23. 11. ostane: kartica klicev je vidna BREZ drsenja. Kaj jamci CSS, pripenja preizkus »brez drsenja« spodaj; kartica ni odvisna od
// izbire oken in vodi na vse klice (»+ Več« z dostopnim imenom »Vsi klici«).
test("domov.tsx: kartica klicev je v mrezi kartic, brez pogoja izbire oken, s povezavo Vsi klici", () => {
  const vir = readFileSync(path.join(TU, "domov.tsx"), "utf8");
  const mreza = vir.indexOf('<div className="lina-domov-kartice">');
  assert.ok(mreza > 0);
  const za = vir.slice(mreza);
  const kartica = za.indexOf('className="lina-karta lina-zadnji-klici"');
  assert.ok(kartica > 0, "kartica je v mrezi kartic");
  assert.ok(!/jeOknoVidno\([^)]*\)\s*\?\s*\(?\s*<section className="lina-karta lina-zadnji-klici"/.test(vir), "kartica ne sme biti odvisna od izbire oken");
  const telo = za.slice(kartica, za.indexOf("</section>", kartica));
  assert.match(telo, /zadnji\.map/);
  assert.match(telo, /t\("d2VsiKlici"\)/);
  assert.match(telo, /onOdpri\("klic"\)/);
  assert.match(vir, /const zadnji = zadnjiKliciDomov\(klici, pogled === "tajnica" \? NAJVEC_KLICEV_TAJNICE : undefined, zdaj\);/);
  assert.ok(!(VSA_OKNA as readonly string[]).includes("klici"), "kartica ni izbirno okno");
});

test("lina2.css: mreza kartic ima dva stolpca, pod 900 px enega; vrstice kartice so enovrsticne (ne rastejo v visino)", () => {
  const css = readFileSync(path.join(TU, "lina2.css"), "utf8");
  const mreza = css.slice(css.indexOf("\n.lina-domov-kartice {"), css.indexOf("}", css.indexOf("\n.lina-domov-kartice {")));
  assert.match(mreza, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /@media \(width<=900px\)/);
  for (const r of ["lina-zadnji-ime", "lina-zadnji-kaj"]) {
    const blok = css.slice(css.indexOf(`.${r} {`), css.indexOf("}", css.indexOf(`.${r} {`)));
    assert.match(blok, /white-space: nowrap/, r);
    assert.match(blok, /text-overflow: ellipsis/, r);
  }
});

/** Telo bloka `glava { ... }` z upostevanjem gnezdenih oklepajev (pravilo ali @media); zacne pri `od`. */
function blok(css: string, glava: string, od = 0): string {
  const z = css.indexOf(`${glava} {`, od);
  assert.ok(z >= 0, `manjka ${glava}`);
  let globina = 0;
  for (let i = css.indexOf("{", z); i < css.length; i++) {
    if (css[i] === "{") globina++;
    else if (css[i] === "}" && --globina === 0) return css.slice(css.indexOf("{", z) + 1, i);
  }
  throw new Error(`nezaprt blok ${glava}`);
}

// Krog 5 (20. 12. 2026): prej je preizkus zahteval kartico PRVO v desnem stolpcu ob vrhu zaslona. Po skici je v DRUGI vrsti mreze, zato
// »brez drsenja« drzi samo, ce prva vrsta ne more rasti: visina Domova je vezana na okno (100dvh), vsak clen verige do mreze sme pod
// visino svoje vsebine (min-height: 0), obe vrsti mreze sta minmax(0, …fr) in dolga kartica se pomika v sebi. Referencno okno 1280x720.
// NI zajamceno (in ni izmerjeno v tem preizkusu, ker brskalnika tu ni): najmanjsa visina druge vrste v pikah (pozdrav, cipi in obvestilo
// o posodobitvi nad mrezo ji jemljejo prostor); 901-1180 px (en stolpec, kartica klicev je pod pomikom stolpca kartic); <= 900 px in
// okno, nizje od 34rem (stran se pomika).
test("brez drsenja pri 1280x720: prva vrsta kartic ima omejeno visino, zato druga vrsta (Zadnji klici) ostane v oknu", () => {
  const css = readFileSync(path.join(TU, "lina2.css"), "utf8");
  // 1. visina: okvir Domova je visok natanko okno, vsebina in Domov zapolnita preostanek in se smeta skrciti
  const siroko = blok(css, "@media (width>900px)", css.indexOf("/* ---- Domov kot nadzorna plosca"));
  assert.match(blok(siroko, ".lina2-glavni:has(.lina-domov)"), /height: 100dvh;/);
  const min = /min-height: (\d+)rem;/.exec(blok(siroko, ".lina2-glavni:has(.lina-domov)"));
  assert.ok(min && Number(min[1]) * 16 <= 720, "najmanjsa visina okvirja ne presega referencnih 720 px (sicer bi se stran pomikala)");
  const vsebina = blok(siroko, ".lina2-vsebina:has(> .lina-domov)");
  for (const d of ["display: flex;", "flex-direction: column;", "min-height: 0;"]) assert.ok(vsebina.includes(d), `.lina2-vsebina: ${d}`);
  for (const d of ["flex: 1 1 0;", "min-height: 0;"]) assert.ok(blok(siroko, ".lina-domov").includes(d), `.lina-domov: ${d}`);
  assert.match(blok(css, "\n.lina2-glavni"), /flex-direction: column;[\s\S]*display: flex;/, "okvir je stolpec: vsebina dobi preostalo visino");
  // 2. veriga do mreze: nikjer `auto` vrstice ali min-height vsebine
  assert.match(blok(css, "\n.lina-domov"), /grid-template-rows: minmax\(0, 1fr\);/);
  const levo = blok(css, "\n.lina-domov-levo");
  assert.match(levo, /grid-template-rows: minmax\(0, 1fr\);/);
  assert.match(levo, /min-height: 0;/);
  const pregled = blok(css, "\n.lina-domov-pregled");
  for (const d of ["display: flex;", "flex-direction: column;", "min-height: 0;"]) assert.ok(pregled.includes(d), `.lina-domov-pregled: ${d}`);
  // 3. mreza: dve vrsti, obe omejeni (prva ne more rasti cez svoj delez), kartice se pomikajo v sebi
  const mreza = blok(css, "\n.lina-domov-kartice");
  for (const d of ["flex: 1 1 0;", "min-height: 0;", "display: grid;"]) assert.ok(mreza.includes(d), `.lina-domov-kartice: ${d}`);
  const vrste = /grid-template-rows: minmax\(0, ([\d.]+)fr\) minmax\(0, ([\d.]+)fr\);/.exec(mreza);
  assert.ok(vrste, "obe vrsti mreze sta minmax(0, …fr): nobena ne raste z vsebino");
  assert.ok(Number(vrste[2]) / (Number(vrste[1]) + Number(vrste[2])) >= 0.4, "druga vrsta dobi vsaj 40 % visine mreze");
  assert.doesNotMatch(mreza, /grid-auto-rows|max-content|min-content|\bauto\b/);
  const kartica = blok(css, "\n.lina-domov-kartice > *");
  for (const d of ["min-height: 0;", "overflow-y: auto;"]) assert.ok(kartica.includes(d), `kartica: ${d}`);
  // 4. referencna sirina 1280 px je v razporedu 2 x 2 (en stolpec velja samo do vkljucno 1180 px), pri 720 px visine se misel dneva umakne
  const enStolpec = [...css.matchAll(/@media \(900px < width <= (\d+)px\) \{/g)].filter((m) => blok(css, m[0].slice(0, -2), m.index).includes(".lina-domov-kartice { display: flex;"));
  assert.equal(enStolpec.length, 1, "en sam prelom v en stolpec kartic");
  assert.ok(Number(enStolpec[0]![1]) < 1280, "pri 1280 px sta kartici v dveh stolpcih");
  assert.match(blok(css, "@media (max-height: 800px) and (width>900px)"), /\.lina-domov-pregled \.lina-majhni,/);
  // 5. v mrezi so najvec STIRJE otroci, kartica klicev je zadnji: s petim bi zdrsnila v tretjo (neomejeno) vrsto
  const vir = readFileSync(path.join(TU, "domov.tsx"), "utf8");
  const odMreze = vir.slice(vir.indexOf('<div className="lina-domov-kartice">'));
  const telo = odMreze.slice(0, odMreze.search(/\n {12}<\/div>/));
  const otroci = telo.split("\n").filter((v) => /^ {14}(?:<[A-Za-z]|\{(?!\/\*))/.test(v)).map((v) => v.trim().slice(0, 60));
  assert.equal(otroci.length, 4, otroci.join(" | "));
  assert.match(otroci[3]!, /^<section className="lina-karta lina-zadnji-klici"/);
});

test("besedila kartice v slovenscini in anglescini", () => {
  assert.equal(t("d2ZadnjiKlici"), "Zadnji klici");
  assert.equal(t("d2VsiKlici"), "Vsi klici");
  assert.equal(t("d2ZadnjiKlici", "en"), "Recent calls");
  assert.equal(t("d2VsiKlici", "en"), "All calls");
});
