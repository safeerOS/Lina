/**
 * Pregled delte 3 (20. 12. 2026, SREDNJE): en Esc ustavi vse, na vsaki strani. Prej sta poslusalca tipke na oknu (dok z zanko zaslona,
 * plosca pogovora) odlocala po vrstnem redu vezave: dokov je po menjavi strani starejsi, oznacil je dogodek (preventDefault) in plosca
 * ni ustavila odgovora, govora ali samodejnega posnetka.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { jeEscUstavi, obEscUstavi, RED_ESC, ustaviVseObEsc } from "./esc-ustavi.ts";
import { izvediEsc, korakiEsc } from "./zanka-poslusanja.ts";

const esc = (d: Record<string, unknown> = {}) => ({ key: "Escape", defaultPrevented: false, target: null, ...d });

test("en Esc ustavi zanko zaslona IN pogovor, v istem vrstnem redu ne glede na to, kdo se je vezal prvi", () => {
  for (const prvi of ["zanka", "pogovor"] as const) {
    const klici: string[] = [];
    const drugi = prvi === "zanka" ? "pogovor" : "zanka";
    const a = obEscUstavi(prvi, () => klici.push(prvi));
    const b = obEscUstavi(drugi, () => klici.push(drugi));
    assert.deepEqual(ustaviVseObEsc(esc()), ["zanka", "pogovor"], `vezan prvi: ${prvi}`);
    assert.deepEqual(klici, ["zanka", "pogovor"], "dok (starejsi poslusalec) ne zadrzi plosce pogovora");
    a();
    b();
  }
  assert.deepEqual([...RED_ESC], ["zanka", "pogovor"]);
  assert.deepEqual(ustaviVseObEsc(esc()), [], "po odvezavi nic");
});

test("ista zanka zaslona z vec nadzori (dok, plosca, platno): »ustavi« se poslje enkrat; plosce pogovora se ustavijo vse", () => {
  let zanka = 0;
  let pogovor = 0;
  const odvezi = [obEscUstavi("zanka", () => zanka++), obEscUstavi("zanka", () => zanka++), obEscUstavi("pogovor", () => pogovor++), obEscUstavi("pogovor", () => pogovor++)];
  ustaviVseObEsc(esc());
  assert.deepEqual([zanka, pogovor], [1, 2]);
  odvezi.forEach((o) => o());
});

test("napaka enega ustavljalca ne zadrzi drugih", () => {
  let pogovor = 0;
  const odvezi = [obEscUstavi("zanka", () => { throw new Error("streznik"); }), obEscUstavi("pogovor", () => pogovor++)];
  assert.doesNotThrow(() => ustaviVseObEsc(esc()));
  assert.equal(pogovor, 1);
  odvezi.forEach((o) => o());
});

test("Esc, ki ga je obdelal kdo drug (dok zapre razsiritev, meni), dialog in sestavljanje znakov ne ustavijo nicesar", () => {
  let klicev = 0;
  const odvezi = obEscUstavi("pogovor", () => klicev++);
  const vDialogu = { closest: (s: string) => (s.includes("dialog") ? {} : null) };
  for (const e of [esc({ defaultPrevented: true }), esc({ key: "Enter" }), esc({ isComposing: true }), esc({ keyCode: 229 }), esc({ target: vDialogu })]) {
    assert.equal(jeEscUstavi(e), false);
    ustaviVseObEsc(e);
  }
  assert.equal(klicev, 0);
  assert.equal(jeEscUstavi(esc({ target: { closest: () => null } })), true);
  odvezi();
});

test("pogovor ob Esc: posnetek brez klika ali cakajoci prepis brez klika se zavrze IN odgovor ali govor se ustavi (prej: samo eno od obojega)", () => {
  const mirno = { brezKlika: false, mikrofon: false, prepisujeBrezKlika: false, caka: false, vVrsti: false };
  assert.deepEqual(korakiEsc(mirno), ["govor"]);
  assert.deepEqual(korakiEsc({ ...mirno, caka: true }), ["odgovor"], "»ustavi« odgovora utisa tudi govor");
  assert.deepEqual(korakiEsc({ ...mirno, brezKlika: true, mikrofon: true }), ["posnetek", "govor"]);
  assert.deepEqual(korakiEsc({ ...mirno, brezKlika: true, mikrofon: true, caka: true }), ["posnetek", "odgovor"]);
  assert.deepEqual(korakiEsc({ ...mirno, prepisujeBrezKlika: true }), ["prepis", "govor"], "prepis samodejnega posnetka se po Esc ne poslje");
  assert.deepEqual(korakiEsc({ ...mirno, brezKlika: false, mikrofon: true }), ["govor"], "rocno narekovanje (klik lastnika) ostane");
  assert.deepEqual(korakiEsc({ ...mirno, brezKlika: true, mikrofon: false }), ["govor"], "zastavica zadnjega posnetka brez odprtega mikrofona ne pomeni nic");
  // krog 5: sporocilo v vrsti se po Esc ne poslje samo (kot pri »Ustavi vse«)
  assert.deepEqual(korakiEsc({ ...mirno, vVrsti: true, caka: true }), ["vrsta", "odgovor"]);
  assert.deepEqual(korakiEsc({ ...mirno, vVrsti: true, brezKlika: true, mikrofon: true }), ["posnetek", "vrsta", "govor"]);
});

// Krog 5 (20. 12. 2026, SREDNJE): posnetek, ki ga je zacela PREKINITEV Lininega govora z glasom (brez klika; tudi televizija ali druga
// oseba), je Esc pustil teci: prepisal se je, poslal Lini in zanka je tekla naprej. Esc zavrze VSAK posnetek brez klika lastnika.
test("krog 5: Esc zavrze tudi posnetek, zacet s prekinitvijo govora, in posnetek, ki se sele odpira (getUserMedia se caka)", () => {
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  // zastavica, ki jo bereta Esc in skrito okno, velja za zanko IN prekinitev (prej samo `vZanki`)
  assert.match(pogovor, /const brezKlika = vZanki \|\| samodejno === "prekinitev";\s*samodejniPosnetek\.current = brezKlika;/);
  assert.doesNotMatch(pogovor, /samodejniPosnetek\.current = vZanki;/);
  // mikrofon = zaklep (od odpiranja do rec.onstop), ne `snemanje.current` (ta je med odpiranjem se null)
  assert.match(pogovor, /brezKlika: samodejniPosnetek\.current, mikrofon: zaklepMikrofona\.current\.zaseden,/);
  assert.match(pogovor, /if \(!samodejniPosnetek\.current \|\| !zaklepMikrofona\.current\.zaseden\) return false;\s*zavrziPosnetek\.current = true;\s*naprejPoOdgovoru\.current = false;\s*snemanje\.current\?\.ustavi\(\);/);
  // posnetek, ki se odpre po Esc, se takoj ustavi in zavrze (zavrziPosnetek se bere po rec.start in v rec.onstop)
  assert.match(pogovor, /okvir = requestAnimationFrame\(risi\);\s*if \(zavrziPosnetek\.current\) ustavi\(\);/);
  assert.match(pogovor, /if \(zavrziPosnetek\.current\) \{\s*zavrziPosnetek\.current = false;\s*setStanje\("mirno"\);\s*return;/);
});

test("krog 5: izvediEsc - zanka poslusanja se VEDNO konca, vsak korak sprozi svoje dejanje [B3, B4]", () => {
  const klici: string[] = [];
  const d = {
    koncajZanko: () => klici.push("zanka"),
    zavrziPosnetek: () => klici.push("posnetek"),
    zavrziPrepis: () => klici.push("prepis"),
    zavrziVrsto: () => klici.push("vrsta"),
    ustaviOdgovor: () => klici.push("odgovor"),
    utisaj: () => klici.push("govor"),
  };
  const mirno = { brezKlika: false, mikrofon: false, prepisujeBrezKlika: false, caka: false, vVrsti: false };
  izvediEsc(mirno, d);
  assert.deepEqual(klici.splice(0), ["zanka", "govor"], "tudi ko nic ne tece: odgovor, ki se pride, zanke ne nadaljuje");
  izvediEsc({ ...mirno, prepisujeBrezKlika: true, vVrsti: true, caka: true }, d);
  assert.deepEqual(klici.splice(0), ["zanka", "prepis", "vrsta", "odgovor"]);
  izvediEsc({ ...mirno, brezKlika: true, mikrofon: true }, d);
  assert.deepEqual(klici.splice(0), ["zanka", "posnetek", "govor"]);
  // vezava dejanj v pogovor.tsx (.tsx se v node:test ne izvede)
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  const esc = pogovor.slice(pogovor.indexOf("naEscRef.current = () =>"), pogovor.indexOf('useEffect(() => obEscUstavi("pogovor"'));
  assert.match(esc, /naEscRef\.current = \(\) => izvediEsc\(/);
  assert.match(esc, /koncajZanko: \(\) => \{ naprejPoOdgovoru\.current = false; \}/, "B4");
  assert.match(esc, /zavrziPosnetek: zavrziSamodejniPosnetek,/);
  assert.match(esc, /zavrziPrepis: \(\) => \{ zavrziPrepis\.current = true; \}/, "B3: rec.onstop ga po cakanju zavrze in napove");
  assert.match(esc, /zavrziVrsto: \(\) => nastaviVrsto\(null\),/);
  assert.match(esc, /ustaviOdgovor: ustavi,\s*utisaj,/);
  assert.match(esc, /prepisujeBrezKlika: stanjeRef\.current === "prepisujem" && prepisBrezKlika\.current, caka: cakaRef\.current, vVrsti: vVrsti !== null \}/);
  // B13: stanje »prepisujem« mora biti v ref TAKOJ (Esc ali skrito okno pred naslednjim izrisom), skupaj z zastavico posnetka brez klika
  assert.match(pogovor, /setStanje\("prepisujem"\);\s*stanjeRef\.current = "prepisujem";[^\n]*\n\s*prepisBrezKlika\.current = brezKlika;\s*zavrziPrepis\.current = false;/);
});

test("krog 5: poslusalec tipke je res vezan na okno - prva prijava ga veze, zadnja odjava odveze, Esc pride do prijavljenih [B10]", () => {
  const vezani = new Map<string, (e: unknown) => void>();
  const g = globalThis as { window?: unknown };
  const prej = g.window;
  g.window = { addEventListener: (ime: string, f: (e: unknown) => void) => vezani.set(ime, f), removeEventListener: (ime: string, f: unknown) => { if (vezani.get(ime) === f) vezani.delete(ime); } };
  try {
    let klicev = 0;
    const a = obEscUstavi("pogovor", () => klicev++);
    const b = obEscUstavi("zanka", () => klicev++);
    assert.deepEqual([...vezani.keys()], ["keydown"], "en poslusalec za vse prijave");
    vezani.get("keydown")!(esc());
    assert.equal(klicev, 2, "tipka Esc na oknu ustavi zanko in pogovor");
    vezani.get("keydown")!(esc({ key: "a" }));
    assert.equal(klicev, 2);
    a();
    assert.equal(vezani.size, 1, "dokler je kdo prijavljen, poslusalec ostane");
    b();
    assert.equal(vezani.size, 0, "po zadnji odjavi ni poslusalca");
  } finally {
    g.window = prej;
  }
});

test("vezava: nadzor zanke in plosca pogovora nimata svojega poslusalca tipke, oba gresta skozi esc-ustavi.ts", () => {
  const nadzor = readFileSync(new URL("./nadzor-zanke.tsx", import.meta.url), "utf8");
  const pogovor = readFileSync(new URL("./pogovor.tsx", import.meta.url), "utf8");
  // B7: prijava samo, KO zanka tece (obrnjen pogoj bi Esc vezal na mirujoco zanko in tekoce ne bi ustavil)
  assert.match(nadzor, /useEffect\(\(\) => \{\s*if \(!tece\) return;\s*return obEscUstavi\("zanka", \(\) => void poslji\(\{ ukaz: "ustavi" \}\)\);\s*\}, \[tece, poslji\]\);/);
  assert.doesNotMatch(nadzor, /addEventListener\("keydown"|preventDefault\(\); \/\/ trak/);
  assert.match(pogovor, /useEffect\(\(\) => obEscUstavi\("pogovor", \(\) => naEscRef\.current\(\)\), \[\]\);/, "vezano enkrat, dejanje bere ref");
  assert.doesNotMatch(pogovor, /addEventListener\("keydown", naEsc\)/);
  assert.match(pogovor, /naEscRef\.current = \(\) => izvediEsc\(/);
  assert.doesNotMatch(pogovor, /korakiEsc\(/, "koraki samo prek izvediEsc (preizkusena cista funkcija)");
  // prepis posnetka brez klika: zavrzen po obeh cakanjih (pretok, prepis), tudi ob skritju okna
  const onstop = pogovor.slice(pogovor.indexOf("rec.onstop = async"), pogovor.indexOf("snemanje.current = { ustavi };"));
  assert.equal(onstop.split("if (prepisZavrzen()) return;").length - 1, 3, "po await konecToka (prazen krog zanke, pred prepisom) in po await prepisFn");
  assert.match(onstop, /if \(!ziv\.current\) return;\s*if \(prepisZavrzen\(\)\) return;\s*naMirno\(\);\s*if \(!izid\.ok\)/, "prepis, ki se vrne po Esc, se ne poslje in ne gre v polje");
  assert.match(pogovor, /else if \(stanjeRef\.current === "prepisujem" && prepisBrezKlika\.current\) zavrziPrepis\.current = true;/, "skrito okno");
});
