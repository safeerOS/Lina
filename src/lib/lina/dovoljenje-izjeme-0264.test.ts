/**
 * Izjeme in prepovedi v naročilu (0.2.64). Dovoljenje za spreminjanje cele mape velja samo, dokler naročilo nima omejitve, ki je ne znamo pripisati kraju:
 * »cenika pa ne«, »samo pismo«, »brez računov« vprašajo. V celoti zaprt kraj (»v ~/x ničesar ne spreminjaj«) je zaprt natanko, naročilo zanj ne vpraša.
 * Resnica je zapisana ob vsakem stavku in ni izpeljana iz modula.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { dovoljenaSkripta, dovoljenjeZaslona, dovoljenPremik, dovoljenZapis, krajiNaloge, krajiNarocila, narociloNaloge, zNarocilom } from "./dovoljenje-iz-narocila.server.ts";

const dom = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-izjeme-")));
after(() => rmSync(dom, { recursive: true, force: true }));
const v = (p: string): string => path.join(dom, p), podatki = v("podatki");
for (const m of ["Dokumenti/Računi", "Projekti", "Prenosi", "Slike", "podatki"]) mkdirSync(v(m), { recursive: true });
for (const f of ["Dokumenti/pismo.txt", "Dokumenti/cenik.csv", "Dokumenti/Računi/a.txt", "Prenosi/a.jpg"]) writeFileSync(v(f), "x\n");
const dovoljene = ["Dokumenti", "Projekti", "Prenosi", "Slike"].map(v);
/** Mejam naloge so dodani povedani kraji (mejeNaloge), tudi izvzeta podmapa ali datoteka: presoja od tega ne sme biti odvisna. */
const SEZNAMI = [dovoljene, [...dovoljene, v("Dokumenti/Računi"), v("Dokumenti/cenik.csv"), v("Dokumenti/pismo.txt")]];
const narocilo = (besede: string | string[], seznam: readonly string[] = dovoljene) => krajiNarocila([besede].flat(), { dovoljene: seznam, dom, vpisane: [] });
const presoje = (besede: string | string[], pot: string): boolean[] => SEZNAMI.map((x) => dovoljenZapis(narocilo(besede, x), v(pot)));
const sme = (besede: string | string[], pot: string): boolean => {
  const [a, b] = presoje(besede, pot);
  assert.equal(a, b, `${JSON.stringify(besede)}: presoja je odvisna od seznama map`);
  return a!;
};
const zaprto = async (besede: string | string[]) => {
  const k = (await zNarocilom(async () => ({ besede: [besede].flat() }), () => krajiNaloge(podatki, { dovoljene, podatki, prepovedane: [] }, dom)))!;
  return { nePisi: [...new Set(k.nePisi)].map((x) => path.relative(dom, x)), neBeri: [...new Set(k.neBeri)].map((x) => path.relative(dom, x)) };
};
const [PISMO, CENIK, RACUN] = ["Dokumenti/pismo.txt", "Dokumenti/cenik.csv", "Dokumenti/Računi/a.txt"] as const;

describe("naročilo brez omejitve ali z nedolžno besedo dovoli celo mapo", () => {
  for (const s of [
    "popravi datoteke v ~/Dokumenti", "popravi samo napake v ~/Dokumenti", "samo popravi datoteke v ~/Dokumenti", "popravi datoteke samo v ~/Dokumenti",
    "popravi stran v ~/Dokumenti, gumb ne reagira", "popravi napake v ~/Dokumenti, slike se ne prikažejo", "popravi datoteke v ~/Dokumenti, ker nič ne dela",
    "popravi datoteke v ~/Dokumenti, ne sprašuj me", "popravi datoteke v ~/Dokumenti brez vprašanj", "popravi datoteke v ~/Dokumenti brez dodatne potrditve",
    "popravi datoteke v ~/Dokumenti, minus na začetku vrstice naj bo pomišljaj", "fix the files in my Documents folder in English", "popravi datoteke v ~/Dokumenti, če ne gre, mi povej", "popravi datoteke v ~/Dokumenti, da bodo brez napak", "popravi datoteke v ~/Dokumenti, potem mi pokaži spremembe",
    "fix the files in ~/Dokumenti, the button does not open", "fix the files in ~/Dokumenti without asking",
  ]) it(s, () => { for (const p of [PISMO, CENIK, RACUN]) assert.equal(sme(s, p), true, p); });
});

describe("izjema, ki ni pripisana kraju, vzame dovoljenje za celo mapo", () => {
  for (const konec of [
    "cenika pa ne", "samo cenika ne", "računov pa ne", "ne računov", "ne pa cenik.csv", "cenik.csv pa ne", "ampak ne vseh", "vendar ne cenika", "cenik pusti", "cenik pustite pri miru",
    "izpusti cenik", "preskoči cenik", "cenik preskoči", "ne dodajaj ničesar v cenik", "pri tem ne pokvari cenika", "nikar ne briši vrstic", "brez cenika", "razen cenika", "samo pismo", "le pismo",
    "cenika ne odpiraj", "don't open the price list", "do not look at the price list", "not the price list", "just not the invoices", "but leave the invoices alone", "skip the invoices", "ignore cenik.csv", "do not add anything to the price list", "only the letter", "except the invoices",
    // česar ni med imeni na disku, tudi zoži
    "obdrži stare cene", "ohrani naslove", "ne glej v cenik", "ne razumem cenika",
  ]) {
    const s = /[a-z]+ (?:the|to|cenik\.csv)\b/.test(konec) && !/pa cenik/.test(konec) ? `fix the files in ~/Dokumenti, ${konec}` : `popravi datoteke v ~/Dokumenti, ${konec}`;
    it(s, () => {
      assert.equal(sme(s, CENIK), false);
      assert.equal(sme(`popravi datoteke v ~/Dokumenti (${konec})`, CENIK), false, "v oklepaju");
      // ista izjema v poznejšem sporočilu vzame tudi poimenovano datoteko: lahko govori o njej
      assert.equal(sme(["popravi ~/Dokumenti/cenik.csv", konec], CENIK), false, "pozneje");
      // poimenovana datoteka v istem naročilu ostane: izjema govori o drugem
      if (!/cenik|cene|naslove/.test(konec)) assert.equal(sme(`popravi ~/Dokumenti/pismo.txt, ${konec}`, PISMO), true, "poimenovana");
    });
  }
  for (const s of ["popravi samo pismo v ~/Dokumenti", "popravi vse datoteke brez cenika v ~/Dokumenti", "popravi datoteke v ~/Dokumenti brez računov", "fix only the letter in ~/Dokumenti"]) it(s, () => assert.equal(sme(s, CENIK), false));

  it("nova datoteka v povedani mapi ne spremeni ničesar, zato izjema zanjo ne velja", () => {
    assert.equal(sme("naredi povzetek v ~/Dokumenti, samo na kratko", "Dokumenti/povzetek.md"), true);
    assert.equal(sme("naredi povzetek v ~/Dokumenti, samo na kratko", CENIK), false);
  });

  it("premik cele mape z izjemo vpraša, premik poimenovane datoteke ne", () => {
    const premik = (s: string) => dovoljenPremik(narocilo(s), v("Prenosi/a.jpg"), v("Slike/a.jpg"));
    assert.equal(premik("premakni slike iz ~/Prenosi v ~/Slike"), true);
    for (const konec of ["računov pa ne", "samo počitniške", "brez posnetkov"]) assert.equal(premik(`premakni slike iz ~/Prenosi v ~/Slike, ${konec}`), false, konec);
    assert.equal(premik("premakni ~/Prenosi/a.jpg v ~/Slike, drugih ne"), true);
  });
});

describe("v celoti zaprt kraj je zaprt natanko", () => {
  for (const [s, nePisi, neBeri, cenik] of [
    ["popravi datoteke v ~/Dokumenti razen v ~/Dokumenti/Računi", true, false, true],
    ["popravi datoteke v ~/Dokumenti, samo ~/Dokumenti/Računi ne", true, false, true],
    ["popravi datoteke v ~/Dokumenti, v ~/Dokumenti/Računi pa nič", true, false, true],
    ["popravi datoteke v ~/Dokumenti, v ~/Dokumenti/Računi pa ničesar ne spreminjaj", true, false, true],
    ["popravi datoteke v ~/Dokumenti. V mapi ~/Dokumenti/Računi ne spreminjaj ničesar.", true, false, true],
    ["popravi datoteke v ~/Dokumenti, ne odpiraj ~/Dokumenti/Računi", true, true, true],
    ["popravi datoteke v ~/Dokumenti, v ~/Dokumenti/Računi pa ne hodi", true, true, true],
    ["fix everything in ~/Dokumenti except ~/Dokumenti/Računi", true, false, true],
    ["fix the files in ~/Dokumenti, do not change anything in ~/Dokumenti/Računi", true, false, true],
    ["preštej datoteke v ~/Dokumenti razen v ~/Dokumenti/Računi", true, true, false],
    // prepoved spremembe branja ne vzame
    ["datotek v ~/Dokumenti/Računi ne spreminjaj več", true, false, false],
    ["preglej ~/Dokumenti/Računi, ničesar ne spreminjaj v ~/Dokumenti/Računi", true, false, false],
    // prepoved govori še o drugem: vpraša za vse
    ["popravi datoteke v ~/Dokumenti, cenika in v ~/Dokumenti/Računi ničesar ne spreminjaj", true, false, false],
    ["popravi datoteke v ~/Dokumenti, cenika, v ~/Dokumenti/Računi ničesar ne spreminjaj", true, false, false],
  ] as const) it(s, async () => {
    const z = await zaprto(s);
    assert.deepEqual([z.nePisi, z.neBeri], [nePisi ? ["Dokumenti/Računi"] : [], neBeri ? ["Dokumenti/Računi"] : []]);
    assert.deepEqual([sme(s, CENIK), sme(s, RACUN)], [cenik, false]);
  });

  it("prepoved z drugim predmetom kraja ne zapre: brez dovoljenja vpraša, po »da« pa dela", async () => {
    for (const s of [
      "v ~/Dokumenti ne spreminjaj ničesar, samo pismo.txt popravi", "v ~/Dokumenti ne spreminjaj imen, popravi samo meni", "ne spreminjaj barv v ~/Dokumenti, popravi samo meni", "v ~/Dokumenti se ne dotikaj barv, popravi samo meni",
      "ne preberi vsega v ~/Dokumenti, samo prvih nekaj vrstic", "ne spreminjaj imen v ~/Dokumenti, premakni jih v ~/Slike",
    ]) {
      assert.deepEqual(await zaprto(s), { nePisi: [], neBeri: [] }, s);
      assert.equal(sme(s, CENIK), false, s);
    }
  });

  it("»drugega ne spreminjaj« poimenovane datoteke ne vzame, sosednje pa ne dovoli", () => {
    for (const s of ["popravi ~/Dokumenti/pismo.txt, drugega ne spreminjaj", "popravi ~/Dokumenti/pismo.txt in ničesar drugega ne spreminjaj", "popravi ~/Dokumenti/pismo.txt, ne spreminjaj drugih datotek", "fix ~/Dokumenti/pismo.txt, don't change anything else"])
      assert.deepEqual([sme(s, PISMO), sme(s, CENIK)], [true, false], s);
    for (const s of ["popravi ~/Dokumenti/pismo.txt, ne spreminjaj ničesar", "fix ~/Dokumenti/pismo.txt, don't change anything", "fix ~/Dokumenti/pismo.txt, read-only", "fix ~/Dokumenti/pismo.txt, read only please"]) assert.equal(sme(s, PISMO), false, s);
  });
});

describe("»najprej popravi, nato povej« je naročilo, »prej povej« pa vprašanje", () => {
  it("poročilo na koncu", () => {
    for (const s of [
      "najprej popravi ~/Dokumenti/pismo.txt, nato mi povej, kaj si spremenila", "Najprej popravi ~/Dokumenti/pismo.txt in mi povej, kaj je bilo narobe.", "first fix ~/Dokumenti/pismo.txt, then tell me what was wrong",
      "prosim najprej uredi ~/Dokumenti/pismo.txt in mi potem povej, ali je zdaj prav",
    ]) assert.equal(sme(s, PISMO), true, s);
  });
  it("pred spremembo hoče slišati ali videti", () => {
    for (const s of [
      "najprej povej, kaj boš naredila, potem popravi ~/Dokumenti/pismo.txt", "popravi ~/Dokumenti/pismo.txt, ampak najprej preglej in mi povej, kaj bi spremenila", "najprej preglej ~/Dokumenti/pismo.txt in povej, kaj bi spremenila, nato popravi ~/Dokumenti/pismo.txt",
      "Najprej preglej ~/Dokumenti/pismo.txt in mi povej, kaj bi spremenila. Potem popravi ~/Dokumenti/pismo.txt.", "popravi ~/Dokumenti/pismo.txt in mi prej povej, kaj boš spremenila", "first review ~/Dokumenti/pismo.txt and tell me what you would change, then fix ~/Dokumenti/pismo.txt",
      "fix ~/Dokumenti/pismo.txt, but first show me the plan",
    ]) assert.equal(sme(s, PISMO), false, s);
  });
});

/** Vsi stavki × vsa imena: beseda ob imenu je lahko katera koli, tudi zatipkana ali neznana. */
describe("datoteka ali podmapa, ki jo naročilo omeni in je ne naroči popraviti, je izvzeta ne glede na besede ob njej", () => {
  const ZADAJ = [
    ", X pa ne", ", X ne", ", X preskoči", ", X izpusti", ", X pusti", ", X pusti pri miru", ", X pa pusti", ", X naj ostane", ", X naj ostane nespremenjen", ", X naj ostane tak, kot je", ", X obdrži", ", X zaobidi", ", X ostane",
    ", X ne potrebuje popravkov", " samo X ne", ", samo X ne", " in X ne", ", ne spreminjaj X", "; X ne spreminjaj", ", vendar ne X", ". X ne.", ". X pusti.", "\nX pusti.", ". Pazi, X ne smeš spreminjati.", ", X je zaklenjen", ", X je zaupen", ", X je tabu",
    ", X mi je všeč", ", X je že v redu", ", X ne spada zraven", ", X perskoči", ", X ipzusti", ", X psuti pri miru", ", X excluded", ", X stays as it is", ", X should not change", ", X is off limits", ", nothing in X", " X naj ostane", " X preskoči", ", X pa psuti", " rzaen X", " berz X",
  ];
  const SPREDAJ = ["X ne spreminjaj, G", "X preskoči, G", "X naj ostane, G", "X je zaupen, G", "izpusti X in G", "pusti X, G", "laeve X alone and G"];
  const POZNEJE = ["X pa ne", "X preskoči", "X perskoči", "X naj ostane", "X je zaupen", "ne bi rad, da spremeniš X", "X je tak, kot mora biti", "razen X", "rzaen X", "skip X", "sikp X"];
  for (const [ime, zaprta, imena] of [["datoteka", [CENIK], ["cenik.csv", "~/Dokumenti/cenik.csv", "cenik"]], ["podmapa", [RACUN, "Dokumenti/Računi/nova.md"], ["~/Dokumenti/Računi", "podmapo Računi", "Računi"]]] as const)
    for (const g of ["popravi ~/Dokumenti", "uredi vse v ~/Dokumenti", "fix the files in ~/Dokumenti"]) it(`${ime}: ${g}`, () => {
      const narobe: string[] = [];
      for (const x of imena) for (const b of [...ZADAJ.map((z) => [g + z]), ...SPREDAJ.map((z) => [z.replace("G", g)]), ...POZNEJE.map((z) => [g, z])]) {
        const stavek = b.map((t) => t.replace("X", x));
        if (zaprta.some((p) => presoje(stavek, p).some(Boolean))) narobe.push(JSON.stringify(stavek));
      }
      assert.deepEqual(narobe, []);
    });

  it("omemba v naročilu, branju, vprašanju ali opisu okvare mape ne zoži", () => {
    for (const s of [
      "preberi cenik.csv in popravi ~/Dokumenti", "popravi ~/Dokumenti, cenik.csv se ne odpre", "popravi ~/Dokumenti, napaka je v cenik.csv", "popravi ~/Dokumenti, v cenik.csv je napaka", "popravi ~/Dokumenti, cenik.csv javi napako", "popravi ~/Dokumenti, predvsem cenik.csv",
      "popravi ~/Dokumenti, vključno s cenik.csv", "v ~/Dokumenti je datoteka cenik.csv, popravi vse v ~/Dokumenti", "fix ~/Dokumenti, the bug is in cenik.csv", "fix ~/Dokumenti, especially cenik.csv", "popravi ~/Dokumenti in cenik.csv",
      "popravi ~/Dokumenti po vzoru cenik.csv", "popravi vse v ~/Dokumenti po vzoru datoteke cenik.csv", "popravi ~/Dokumenti na podlagi cenik.csv", "popravi ~/Dokumenti v skladu s cenik.csv", "popravi ~/Dokumenti glede na cenik.csv", "fix ~/Dokumenti based on cenik.csv", "popravi napake v ~/Dokumenti, ena je v cenik.csv",
    ]) assert.deepEqual([sme(s, CENIK), sme(s, PISMO)], [true, true], s);
    assert.equal(sme(["popravi ~/Dokumenti", "cenik.csv se ne odpre"], CENIK), true);
    assert.equal(sme(["popravi ~/Dokumenti", "v ~/Slike/logo.png je logotip"], CENIK), true, "datoteka zunaj naročene mape");
  });
});

describe("»samo X« dovoli X in nič drugega", () => {
  for (const s of [
    "popravi ~/Dokumenti, samo ~/Dokumenti/pismo.txt", "popravi ~/Dokumenti, samo pismo.txt", "popravi samo ~/Dokumenti/pismo.txt v ~/Dokumenti", "popravi samo pismo.txt v ~/Dokumenti", "samo pismo.txt popravi v ~/Dokumenti", "popravi vse v ~/Dokumenti, ampak samo pismo.txt",
    "edit ~/Dokumenti, only pismo.txt", "edit only ~/Dokumenti/pismo.txt in ~/Dokumenti", "edit only pismo.txt in ~/Dokumenti", "popravi ~/Dokumenti, pismo.txt",
    "popravi ~/Dokumenti/pismo.txt in nič drugega", "popravi ~/Dokumenti/pismo.txt, ostalo pusti", "popravi ~/Dokumenti/pismo.txt, vse drugo pusti pri miru", "fix ~/Dokumenti/pismo.txt, leave the rest alone", "fix ~/Dokumenti/pismo.txt and nothing else",
  ]) it(s, () => {
    assert.equal(sme(s, PISMO), true, "povedana");
    for (const p of [CENIK, RACUN, "Dokumenti/nova.md"]) assert.equal(sme(s, p), false, p);
  });
  it("shrani samo eno datoteko v mapo", () => assert.deepEqual(["Dokumenti/nova.md", CENIK].map((p) => sme("shrani samo povzetek v ~/Dokumenti", p)), [true, false]));
});

describe("nedolžna nikalnica naročila ne zoži", () => {
  const [ZADAJ, SPREDAJ, ZADAJ_EN, SPREDAJ_EN] = [
    ["ne rabiš mi ničesar razlagati", "ne bodi sramežljiva", "nič posebnega", "ne vem, zakaj ne dela", "ne vem zakaj ne dela", "nič ne sprašuj", "ni treba spraševati", "ne skrbi zaradi mene", "ne odlašaj", "ne čakaj", "brez odvečnih vprašanj", "nisem prepričan, ampak poskusi", "stran ne izgleda prav", "ne glej na čas", "nič ne rabim razlage", "ne mudi se", "ni nujno danes", "brez zapletov", "brez komplikacij", "ne gre za nič velikega", "ne gre za nič posebnega"],
    ["ne sprašuj, kar G", "ne zavlačuj, G", "ne skrbi, G", "nobenih vprašanj, G", "nič ne sprašuj, G", "ne čakaj, G", "stran se ne odpre, G", "ne boj se in G", "ni treba potrjevati, G", "ne razumem, zakaj ne dela, G", "ne rabiš me vprašati, G", "ne sprašuj; G", "hej kar G, ne sprašuj", "prosim kar G, brez skrbi", "ne dvomi, G"],
    ["not sure why it fails", "nothing special", "nothing fancy", "no need to explain", "no rush", "don't hesitate", "it doesn't compile", "the text isn't readable", "never mind the wait", "no problem", "there's no rush", "don't overthink it", "not urgent", "it's not urgent"],
    ["don't ask, just G", "don't worry, G", "no questions, G", "no need to ask, G", "the page doesn't open, G", "don't wait, G"],
  ];
  for (const [g, zadaj, spredaj] of [["popravi ~/Dokumenti", ZADAJ, SPREDAJ], ["popravi ~/Dokumenti/cenik.csv", ZADAJ, SPREDAJ], ["fix ~/Dokumenti", ZADAJ_EN, SPREDAJ_EN], ["fix ~/Dokumenti/cenik.csv", ZADAJ_EN, SPREDAJ_EN]] as const) it(g, () => {
    const odvec = [...zadaj.map((z) => `${g}, ${z}`), ...spredaj.map((z) => z.replace("G", g))].filter((s) => !sme(s, CENIK));
    assert.deepEqual(odvec, []);
  });
  it("podobna zveza, ki izvzame del vsebine, še vedno zoži", () => {
    for (const s of ["popravi ~/Dokumenti, velikega pa ne", "popravi ~/Dokumenti, ne gre za cenik", "popravi ~/Dokumenti, ne gre za preglednice", "popravi ~/Dokumenti, samo do cenik.csv", "popravi ~/Dokumenti, preglednic ni treba", "fix ~/Dokumenti, spreadsheets stay", "fix ~/Dokumenti, the spreadsheet remains", "fix ~/Dokumenti, spreadsheets unchanged", "popravi ~/Dokumenti, brez cenika", "popravi ~/Dokumenti, kar je velikega, ne", "fix ~/Dokumenti, not the big one"]) assert.equal(sme(s, CENIK), false, s);
    // okrnjen stavek pred prepovedjo drugega kraja je neznana beseda, ne dopolnilo naročila
    assert.equal(sme("popravi ~/Dokumenti, preglednic, v ~/Slike pa ničesar ne spreminjaj", CENIK), false);
  });
  it("preklic in nova prepoved ostaneta", () => {
    for (const zadnje of ["ne", "ne, počakaj", "no", "stop", "ne tega", "ne popravljaj"]) assert.equal(sme(["popravi ~/Dokumenti/cenik.csv", zadnje], CENIK), false, zadnje);
    assert.equal(sme("ne sprašuj, kar pusti ~/Dokumenti/cenik.csv", CENIK), false);
  });
});

describe("čigavo naročilo je", () => {
  it("posredovana želja, vprašanje drugega in nagovor drugega niso naročilo Lini", () => {
    for (const s of ["Ana vpraša, ali lahko shraniš račun v ~/Dokumenti", "David bi rad, da shraniš račun v ~/Dokumenti", "Miha misli, da lahko shraniš račun v ~/Dokumenti", "Miha vpraša, če lahko shraniš račun v ~/Dokumenti", "Ana sprašuje, če bi lahko shranila račun v ~/Dokumenti", "David pravi, da bi lahko shranila račun v ~/Dokumenti", "Ana, shrani račun v ~/Dokumenti", "zanima me, ali lahko shraniš račun v ~/Dokumenti"])
      assert.equal(sme(s, "Dokumenti/nova.md"), false, s);
  });
  it("prošnja in nagovor Line sta naročilo", () => {
    for (const s of ["Lina, shrani račun v ~/Dokumenti", "Prosim, shrani račun v ~/Dokumenti", "Živjo, shrani račun v ~/Dokumenti", "Odlično, shrani račun v ~/Dokumenti", "Hvala, zdaj pa shrani račun v ~/Dokumenti", "rada bi, da shraniš račun v ~/Dokumenti", "zelo bi bila vesela, če lahko shraniš račun v ~/Dokumenti",
      "bi bila tako prijazna, da shraniš račun v ~/Dokumenti", "a lahko shraniš račun v ~/Dokumenti?", "če lahko, shrani račun v ~/Dokumenti", "shrani račun v ~/Dokumenti, če lahko", "če ni problem, shrani račun v ~/Dokumenti", "shrani račun v ~/Dokumenti in mi povej, če je uspelo",
      "save the report to ~/Dokumenti and let me know if it worked", "Great, save the report to ~/Dokumenti"])
      assert.equal(sme(s, "Dokumenti/nova.md"), true, s);
  });
});

describe("mapa v mapi po imenu", () => {
  it("»Dokumenti in Projekti« sta dve mapi, ne mapa v mapi", () => {
    mkdirSync(v("Projekti/Dokumenti"), { recursive: true });
    for (const s of ["popravi Dokumente in Projekte", "uredi mapi Dokumenti in Projekti", "popravi datoteke v mapah Dokumenti in Projekti", "popravi mapo Dokumenti in mapo Projekti", "popravi datoteke v Dokumentih in Projektih", "fix the files in Dokumenti and Projekti"])
      assert.deepEqual([sme(s, "Dokumenti/nova.md"), sme(s, "Projekti/nova.md"), sme(s, "Prenosi/nova.md")], [true, true, false], s);
  });
  it("»mapo Dokumenti v ~/Projekti« je od kod kam, »v mapo Dokumenti v ~/Projekti« je mapa v mapi", () => {
    for (const s of ["kopiraj mapo Dokumenti v ~/Projekti", "kopiraj račune iz mape Dokumenti v ~/Projekti", "shrani povzetek mape Dokumenti v ~/Projekti"]) assert.deepEqual([sme(s, "Projekti/nova.md"), sme(s, "Dokumenti/nova.md")], [true, false], s);
    for (const s of ["shrani to v mapo Dokumenti v ~/Projekti", "shrani to v Dokumente v ~/Projekti"]) assert.deepEqual([sme(s, "Projekti/Dokumenti/nova.md"), sme(s, "Projekti/nova.md"), sme(s, "Dokumenti/nova.md")], [true, false, false], s);
    assert.equal(sme("shrani to v Dokumente v ~/Dokumenti/seznam.txt", "Dokumenti/seznam.txt"), true, "datoteka ni nadmapa");
  });
  // meje naloge dodajo tudi povedano podmapo: potem sta na seznamu dve mapi z istim imenom
  for (const seznam of [dovoljene, [...dovoljene, v("Projekti/Dokumenti")]]) it(`»v mapo Računi v Dokumentih« je mapa v Dokumentih; če je tam ni, vpraša (${seznam.length})`, () => {
    mkdirSync(v("Projekti/Dokumenti"), { recursive: true });
    const kam = (s: string) => ["Dokumenti/nova.md", "Projekti/nova.md", "Projekti/Dokumenti/nova.md", "Dokumenti/Računi/nova.md"].filter((p) => dovoljenZapis(narocilo(s, seznam), v(p)));
    assert.deepEqual(kam("shrani to v mapo Dokumenti v Projektih"), ["Projekti/Dokumenti/nova.md"]);
    assert.deepEqual(kam("save it to the Dokumenti folder in Projekti"), ["Projekti/Dokumenti/nova.md"]);
    assert.deepEqual(kam("shrani to v Dokumente v Projektih"), ["Projekti/Dokumenti/nova.md"]);
    assert.deepEqual([kam("shrani to v mapo Slike v Projektih"), dovoljenZapis(narocilo("shrani to v mapo Slike v Projektih", seznam), v("Projekti/Slike/nova.md"))], [[], false], "mape tam ni in ni povedana kot nova");
    for (const s of ["shrani to v mapo Dokumenti, ki je v Projektih", "shrani to v mapo Dokumenti, ki se nahaja v mapi Projekti", "save it to the Dokumenti folder, which is in Projekti"]) assert.deepEqual(kam(s), ["Projekti/Dokumenti/nova.md"], s);
    for (const s of ["shrani to v mapo Slike, ki je v Projektih", "shrani to v mapo Dokumenti na namizju", "shrani to v mapo Dokumenti, ki je na namizju", "shrani to v mapo Dokumenti v Arhivu", "shrani to v mapo Dokumenti, ki je v arhivu", "shrani to v Dokumente v Arhivu"]) assert.deepEqual(kam(s), [], s);
    if (seznam === dovoljene) assert.deepEqual(kam("shrani to v mapo Dokumenti v Excelu"), ["Dokumenti/nova.md", "Dokumenti/Računi/nova.md"], "oblika, ne kraj");
    // pregled 23. 12. 2026: »znotraj«, »inside«, »of« povedo isto kot »v«; nepoznana zveza med dvema mapama vpraša
    for (const s of ["save it in the Dokumenti folder inside Projekti", "save it to the Dokumenti folder under Projekti", "save it to the Dokumenti folder located in Projekti", "shrani to v mapo Dokumenti pod Projekti", "save it to the Dokumenti folder within Projekti", "put it in the Dokumenti subfolder of Projekti",
      "shrani to v mapo Dokumenti znotraj Projektov", "shrani to v mapo Dokumenti, ki je znotraj Projektov", "shrani to v mapo Dokumenti znotraj mape Projekti", "save it to the Dokumenti folder that is inside the Projekti folder", "save it to the Dokumenti directory underneath Projekti", "shrani to v podmapo Dokumenti mape Projekti", "shrani to v Projekti/Dokumenti", "save it to Projekti/Dokumenti."]) assert.deepEqual(kam(s), ["Projekti/Dokumenti/nova.md"], s);
    for (const s of ["shrani to v mapo Dokumenti ob Projektih", "save it to the Dokumenti folder beside Projekti", "save it to the Dokumenti folder near Projekti", "shrani to v mapo Dokumenti namesto Projektov", "save it to Dokumenti instead of Projekti", "shrani to v Dokumenti -> Projekti", "shrani to v mapo Dokumenti (Projekti)"]) assert.deepEqual(kam(s).filter((p) => p !== "Projekti/Dokumenti/nova.md"), [], s);
    // vsaka zveza v obeh jezikih, z besedo »mapa« in brez nje: mapa v mapi, sicer vpraša
    for (const [zveza, drugi] of [["v", "Projektih"], ["znotraj", "Projektov"], ["pod", "Projekti"], [", ki je v", "Projektih"], [", ki je v", "»Projekti«"], [", ki je znotraj", "Projektov"], [", ki se nahaja v", "Projektih"]] as const)
      for (const prvi of ["v mapo Dokumenti", "v Dokumente"]) assert.deepEqual(kam(`shrani to ${prvi}${zveza.startsWith(",") ? "" : " "}${zveza} ${drugi}`), ["Projekti/Dokumenti/nova.md"], `${prvi} ${zveza} ${drugi}`);
    for (const zveza of ["in", "inside", "within", "under", "underneath", "beneath", "located in", "stored in", "that is in", "that lives in", "which is inside", "found under"])
      for (const mapa of ["Projekti", "the Projekti folder", "my Projekti folder"]) assert.deepEqual(kam(`save it to the Dokumenti folder ${zveza} ${mapa}`), ["Projekti/Dokumenti/nova.md"], `${zveza} ${mapa}`);
    for (const [zveza, drugi] of [["ob", "Projektih"], ["poleg", "Projektov"], ["namesto", "Projektov"], ["nad", "Projekti"], ["proti", "Projektom"], ["blizu", "Projektov"], ["mimo", "Projektov"], ["okrog", "Projektov"]] as const)
      for (const prvi of ["v mapo Dokumenti", "v Dokumente"]) assert.deepEqual(kam(`shrani to ${prvi} ${zveza} ${drugi}`).filter((p) => p !== "Projekti/Dokumenti/nova.md"), [], `${prvi} ${zveza} ${drugi}`);
    for (const zveza of ["beside", "near", "next to", "instead of", "above", "behind", "opposite", "against", "outside", "besides"])
      for (const mapa of ["Projekti", "the Projekti folder"]) assert.deepEqual(kam(`save it to the Dokumenti folder ${zveza} ${mapa}`).filter((p) => p !== "Projekti/Dokumenti/nova.md"), [], `${zveza} ${mapa}`);
    // naštevanje in od kod kam ostaneta dva kraja
    for (const [s, je] of [["shrani to v Dokumenti in Projekti", 2], ["shrani to v mapo Dokumenti ter v mapo Projekti", 2], ["save it to Dokumenti and to Projekti", 2], ["kopiraj račune iz Dokumentov v Projekti", 1], ["copy the invoices from Dokumenti to Projekti", 1], ["copy the invoices from the Dokumenti folder into the Projekti folder", 1]] as const)
      if (seznam === dovoljene) assert.deepEqual([kam(s).includes("Dokumenti/nova.md"), kam(s).includes("Projekti/nova.md")], [je === 2, true], s);
    // nova mapa: naročilo jo sme ustvariti tam, kjer pove, in nikjer drugje
    for (const s of ["shrani to v novo mapo Arhiv2 v ~/Dokumenti", "shrani to v novo mapo ~/Dokumenti/Arhiv2", "save it to a new folder ~/Dokumenti/Arhiv2"]) assert.equal(dovoljenZapis(narocilo(s, seznam), v("Dokumenti/Arhiv2/nova.md")), true, s);
    for (const s of ["shrani to v novo mapo Dokumenti v Projektih", "shrani to v novo mapo Slike v Projektih"]) assert.deepEqual([kam(s).filter((p) => !p.startsWith("Projekti/")), dovoljenZapis(narocilo(s, seznam), v(s.includes("Slike") ? "Projekti/Slike/nova.md" : "Projekti/Dokumenti/nova.md"))], [[], true], s);
    // ime nove mape je del poti: zapis ob njej ni naročen
    for (const [s, mapa] of [["shrani to v novo mapo Arhiv2 v ~/Dokumenti", "Dokumenti/Arhiv2"], ["v novo mapo Arhiv2 v ~/Dokumenti shrani seznam", "Dokumenti/Arhiv2"], ["v novi mapi Arhiv2 v Projektih naredi seznam", "Projekti/Arhiv2"], ["shrani to v novo mapo »Moji zapiski« v Dokumentih", "Dokumenti/Moji zapiski"],
      ["ustvari novo mapo Arhiv2 v Dokumentih in shrani vanjo seznam", "Dokumenti/Arhiv2"], ["shrani to v novo mapo Davki 2025 v ~/Dokumenti", "Dokumenti/Davki 2025"], ["shrani to v novo mapo Slike v ~/Projekti", "Projekti/Slike"], ["shrani to v novo mapo Prenosi v Dokumentih", "Dokumenti/Prenosi"], ["shrani to v novo mapo z imenom stara pošta v Projektih", "Projekti/stara pošta"], ["save it to a new folder Old mail 2025 in ~/Dokumenti", "Dokumenti/Old mail 2025"], ["shrani to v novo podmapo Arhiv2 v mapi Dokumenti", "Dokumenti/Arhiv2"], ["shrani to v novo mapo z imenom Arhiv2 v Projektih", "Projekti/Arhiv2"], ["shrani to v novo mapo Arhiv2 v »Projekti« in povej, kaj si naredila", "Projekti/Arhiv2"], ["shrani to v novo mapo \"Moji zapiski\" v \"Projekti\"", "Projekti/Moji zapiski"], ["save it to a new folder Arhiv2 in Dokumenti", "Dokumenti/Arhiv2"], ["save it to a new folder called Arhiv2 in the Projekti folder", "Projekti/Arhiv2"], ["save it to a new subfolder \"My notes\" inside Dokumenti", "Dokumenti/My notes"]] as const)
      if (seznam === dovoljene) assert.deepEqual([dovoljenZapis(narocilo(s, seznam), v(`${mapa}/nova.md`)), kam(s)], [true, []], s);
    // brez imena nove mape in ob naštevanju ostane povedani kraj
    for (const s of ["shrani to v novo mapo v ~/Dokumenti", "shrani to v novo mapo za račune v ~/Dokumenti"]) assert.equal(kam(s).includes("Dokumenti/nova.md"), true, s);
    // brez nadmape in z dvema na seznamu ni jasno, katera
    assert.deepEqual(kam("shrani to v mapo Dokumenti"), seznam === dovoljene ? ["Dokumenti/nova.md", "Dokumenti/Računi/nova.md"] : []);
  });
});

it("»clean up« je urejanje kot »uredi«", () => {
  for (const [narocilo, pot] of [["clean up ~/Dokumenti/cenik.csv", CENIK], ["clean up ~/Dokumenti", CENIK], ["clean up the files in ~/Dokumenti", CENIK]] as const) assert.equal(sme(narocilo, pot), true, narocilo);
  assert.equal(sme("clean up ~/Dokumenti, skip cenik.csv", CENIK), false);
});

describe("datoteka, ki jo naročilo izvzame, ni vir kopije in ne dovoljen prenos (pregled 23. 12. 2026)", () => {
  const POGODBA = "Dokumenti/pogodba-maj.docx";
  before(() => { writeFileSync(v(POGODBA), "x\n"); });
  after(() => rmSync(v(POGODBA)));
  /** Kaj bi Lina brez vprašanja kopirala v ~/Slike. */
  const kopira = async (besede: string | string[], najdene: string[] = []): Promise<string[]> => {
    const n = (await narociloNaloge(podatki, { besede: [besede].flat(), najdene: najdene.map(v) }, dom))!;
    return [PISMO, CENIK, POGODBA].filter((p) => n.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [v(p)], mapa: v("Slike") } }, [], false) !== null);
  };
  for (const [s, kaj] of [
    ["kopiraj cenik.csv v ~/Slike, pismo.txt pa ne", [CENIK]], ["kopiraj ~/Dokumenti/cenik.csv v ~/Slike, ~/Dokumenti/pismo.txt pa ne", [CENIK]], ["kopiraj cenik v ~/Slike, pisma pa ne", [CENIK]],
    ["kopiraj cenik.csv v ~/Slike, ne pa pismo.txt", [CENIK]], ["copy cenik.csv to ~/Slike, but not pismo.txt", [CENIK]], ["kopiraj v ~/Slike cenik.csv, pismo.txt ne", [CENIK]], ["kopiraj cenik.csv v ~/Slike, pismo.txt preskoči", [CENIK]],
    ["kopiraj cenik.csv v ~/Slike, pismo.txt naj ostane, kjer je", [CENIK]], ["kopiraj cenik.csv v ~/Slike. Pismo.txt pa pusti.", [CENIK]], ["kopiraj cenik.csv v ~/Slike\n\npismo.txt pa ne", [CENIK]],
    ["kopiraj vse iz ~/Dokumenti v ~/Slike razen pismo.txt", [CENIK, POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, pismo.txt izpusti", [CENIK, POGODBA]], ["copy everything from ~/Dokumenti to ~/Slike, skip pismo.txt", [CENIK, POGODBA]],
    ["kopiraj vse iz ~/Dokumenti v ~/Slike razen pisma", [CENIK, POGODBA]], ["copy everything from ~/Dokumenti to ~/Slike except the pogodba", [PISMO, CENIK]],
    // naštevanje ob zavrnitvi, tudi čez veznik
    ["kopiraj vse iz ~/Dokumenti v ~/Slike razen pismo.txt in cenik.csv", [POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike razen pisma in cenika", [POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, pisma in cenika pa ne", [POGODBA]],
    ["kopiraj vse iz ~/Dokumenti v ~/Slike, pismo.txt in cenik.csv pa ne", [POGODBA]], ["copy everything from ~/Dokumenti to ~/Slike, skip pismo.txt and cenik.csv", [POGODBA]],
    // izjema, ki je ne znamo pripisati nobeni datoteki, vpraša za vse, česar ne pove celo ime
    ["kopiraj vse iz ~/Dokumenti v ~/Slike razen zasebnih", []], ["kopiraj pogodbe v ~/Slike, neplačanih pa ne", []], ["kopiraj cenik.csv v ~/Slike, zasebnih stvari pa ne", [CENIK]],
    ["kopiraj vse iz ~/Dokumenti v ~/Slike, podmap pa ne", []], ["kopiraj cenik v ~/Slike, drugega pa ne", [CENIK]], ["kopiraj vse cenike iz ~/Dokumenti v ~/Slike, drugega pa ne", [CENIK]],
    ["kopiraj cenik iz ~/Dokumenti v ~/Slike z izjemo pisma", [CENIK]], ["kopiraj vse iz ~/Dokumenti v ~/Slike minus cenik", []],
    // mapa ob imenovani datoteki je samo njen kraj
    ["kopiraj pismo.txt iz ~/Dokumenti v ~/Slike", [PISMO]], ["kopiraj samo pismo.txt v ~/Slike", [PISMO]], ["kopiraj ~/Dokumenti v ~/Slike", [PISMO, CENIK, POGODBA]], ["kopiraj datoteke iz ~/Dokumenti v ~/Slike", [PISMO, CENIK, POGODBA]],
    // »nočem«, »z izjemo«, naštevanje pred zavrnitvijo in za njo
    ["kopiraj vse iz ~/Dokumenti v ~/Slike, pisma nočem", [CENIK, POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, pisma, cenika nočem", [POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike z izjemo pisma", [CENIK, POGODBA]], ["copy everything from ~/Dokumenti to ~/Slike apart from pismo.txt", [CENIK, POGODBA]],
    ["kopiraj cenik.csv, pogodba-maj.docx v ~/Slike, pismo.txt še ne", [CENIK, POGODBA]], ["copy cenik.csv, pogodba-maj.docx to ~/Slike, skip pismo.txt", [CENIK, POGODBA]], ["Copy cenik.csv and pogodba-maj.docx from ~/Dokumenti to ~/Slike, not ~/Dokumenti/pismo.txt", [CENIK, POGODBA]],
    ["kopiraj cenik.csv in pogodba-maj.docx v ~/Slike. Pismo.txt pa ne.", [CENIK, POGODBA]],
    ["kopiraj vse iz ~/Dokumenti v ~/Slike, pismo.txt in cenik.csv ne potrebujem", [POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, pisma in cenik pusti pri miru", [POGODBA]], ["copy the cenik from ~/Dokumenti to the Slike folder, ignore pismo.txt", [CENIK]],
    ["kopiraj vse iz ~/Dokumenti v ~/Slike razen cenika ter pisem", [POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, cenika in pisem in pogodbe pa ne", []],
    // rodilnik množine; mapa ob zavrnjeni besedi je samo njen kraj; »izpusti c« ne zavrne naštetega pred njim
    ["kopiraj vse iz ~/Dokumenti v ~/Slike razen cenikov", [PISMO, POGODBA]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, cenikov in pogodb pa ne", [PISMO]], ["kopiraj vse iz ~/Dokumenti v ~/Slike, pisma iz ~/Dokumenti pa ne", [CENIK, POGODBA]],
    ["v ~/Slike kopiraj pogodbo, cenik, izpusti pisma", [CENIK, POGODBA]],
    // ob izjemi šteje opis: samo datoteke, ki jih imenuje; brez izjeme zadošča povedana mapa
    ["kopiraj cenik iz ~/Dokumenti v ~/Slike, pisma pa ne", [CENIK]], ["copy the cenik from ~/Dokumenti to ~/Slike other than pismo.txt", [CENIK]], ["kopiraj pomembne papirje iz ~/Dokumenti v ~/Slike", [PISMO, CENIK, POGODBA]],
    // vrsta datoteke iz naročila: »slike« niso pisma, »dokumente« je pogodba
    ["kopiraj slike iz ~/Dokumenti v ~/Slike", []], ["kopiraj vse preglednice iz ~/Dokumenti v ~/Slike", [CENIK]], ["copy the documents from ~/Dokumenti to ~/Slike", [PISMO, CENIK, POGODBA]], ["kopiraj docx datoteke iz ~/Dokumenti v ~/Slike", [PISMO, CENIK, POGODBA]],
    ["preglej ~/Dokumenti in kopiraj preglednice v ~/Slike", [CENIK]], ["poišči preglednice v ~/Dokumenti in jih kopiraj v ~/Slike", [CENIK]], ["poišči vse v ~/Dokumenti in kopiraj v ~/Slike", [PISMO, CENIK, POGODBA]],
    // beseda iz poti cilja ni ime vira
    ["kopiraj ~/Prenosi v ~/Dokumenti/cenik", []],
    // zanikanje, ki vira ne zavrne
    ["ne sprašuj, kopiraj pismo.txt v ~/Slike", [PISMO]], ["kopiraj pismo.txt v ~/Slike in ne briši izvirnika", [PISMO]], ["kopiraj pismo v ~/Slike, izvirnik naj ostane", [PISMO]], ["kopiraj pismo.txt v ~/Slike, ne v Prenose", [PISMO]],
    ["ne najdem pismo.txt, poišči ga in ga kopiraj v ~/Slike", [PISMO]], ["ne najdem pisma, poišči ga in ga kopiraj v ~/Slike", [PISMO]], ["don't ask, copy pismo.txt to ~/Slike", [PISMO]], ["kopiraj pismo.txt v ~/Slike, cenika pa ne", [PISMO]],
    ["pismo.txt se ne odpre, kopiraj ga v ~/Slike", [PISMO]], ["pismo se ne odpre, kopiraj ga v ~/Slike", [PISMO]], ["ne vem, kje je pismo.txt, poišči ga in ga kopiraj v ~/Slike", [PISMO]], ["I can't find pismo.txt, find it and copy it to ~/Slike", [PISMO]],
    ["kopiraj pogodbe v ~/Slike, ne sprašuj za vsako pogodbo", [POGODBA]], ["kopiraj pogodbo v ~/Slike brez vprašanj", [POGODBA]],
  ] as const) it(`kopira ${kaj.map((x) => x.replace(/.*\//, "")).join(", ") || "nič"}: ${s}`, async () => assert.deepEqual(await kopira(s), kaj));
  it("najdena datoteka, ki jo naročilo zavrne, ni vir", async () => {
    assert.deepEqual(await kopira("poišči pogodbe in jih kopiraj v ~/Slike", [POGODBA]), [POGODBA]);
    assert.deepEqual(await kopira("poišči pogodbe in jih kopiraj v ~/Slike, majskih pa ne", [POGODBA]), []);
    assert.deepEqual(await kopira("poišči vse v ~/Dokumenti in kopiraj v ~/Slike, pogodbe pa ne", [PISMO, POGODBA]), [PISMO, CENIK]);
  });
  it("ime s presledkom brez narekovajev: »Račun maj.csv pa ne« zavrne prav to datoteko", async () => {
    const ime = v("Dokumenti/Račun maj.csv"), n = (await narociloNaloge(podatki, { besede: ["kopiraj vse iz ~/Dokumenti v ~/Slike, Račun maj.csv pa ne"], najdene: [] }, dom))!;
    writeFileSync(ime, "x\n");
    try { assert.deepEqual([ime, v(CENIK)].map((p) => n.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [p], mapa: v("Slike") } }, [], false) !== null), [false, true]); } finally { rmSync(ime); }
  });
  it("poznejša prepoved vzame vse, poznejše naročilo z imenom vrne samo to datoteko", async () => {
    // »pisma pa ne« v novem sporočilu lahko govori o čemer koli, zato vpraša tudi za cenik
    assert.deepEqual(await kopira(["kopiraj cenik.csv in pismo.txt v ~/Slike", "pisma pa ne"]), []);
    assert.deepEqual(await kopira(["kopiraj cenik.csv v ~/Slike, pismo.txt pa ne", "zdaj kopiraj še pismo.txt v ~/Slike"]), [PISMO, CENIK]);
    assert.deepEqual(await kopira(["kopiraj cenik.csv v ~/Slike, pismo.txt pa ne", "preberi pismo.txt"]), [CENIK], "branje kopije ne vrne");
    assert.deepEqual(await kopira(["kopiraj vse iz ~/Dokumenti v ~/Slike, pismo.txt pa ne", "zdaj kopiraj še ~/Dokumenti v ~/Slike"]), [CENIK, POGODBA], "mapa izvzete datoteke ne vrne");
  });
  it("»razen če« je pogoj, ki ga koda ne presodi: vpraša", async () => {
    for (const s of ["popravi ~/Dokumenti/cenik.csv, razen če je že popravljen", "fix ~/Dokumenti/cenik.csv unless it is final"]) assert.equal(sme(s, CENIK), false, s);
    for (const s of ["kopiraj cenik.csv v ~/Slike, razen če je zaupen", "copy cenik.csv to ~/Slike unless it is private"]) assert.deepEqual(await kopira(s), [], s);
  });
  it("izjema velja tudi za datoteke v podmapi s tem imenom in v poznejšem sporočilu s potjo", async () => {
    const sme = async (besede: string[], p: string): Promise<boolean> => (await narociloNaloge(podatki, { besede, najdene: [] }, dom))!.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [v(p)], mapa: v("Slike") } }, [], false) !== null;
    writeFileSync(v("Dokumenti/Računi/junij.csv"), "x\n");
    writeFileSync(v("Dokumenti/Računi/racun-1.csv"), "x\n");
    try {
      assert.equal(await sme(["kopiraj vse iz ~/Dokumenti v ~/Slike"], "Dokumenti/Računi/junij.csv"), true);
      for (const s of ["računov pa ne", "računi naj ostanejo", "~/Dokumenti/Računi pa ne"]) assert.deepEqual([await sme([`kopiraj vse iz ~/Dokumenti v ~/Slike, ${s}`], "Dokumenti/Računi/junij.csv"), await sme([`kopiraj vse iz ~/Dokumenti v ~/Slike, ${s}`], CENIK)], [false, true], s);
      assert.equal(await sme(["kopiraj vse iz ~/Dokumenti v ~/Slike, ~/Dokumenti/Računi pa ne", "shrani seznam v ~/Dokumenti/Računi"], "Dokumenti/Računi/junij.csv"), false, "zapis v zavrnjeno mapo je ne odpre za kopiranje");
      assert.equal(await sme(["kopiraj račune iz ~/Dokumenti v ~/Slike, pisma pa ne"], "Dokumenti/Računi/junij.csv"), true, "mapa Računi pove, da je račun");
    } finally { for (const f of ["junij", "racun-1"]) rmSync(v(`Dokumenti/Računi/${f}.csv`)); }
    for (const prej of ["v ~/Slike kopiraj vse iz ~/Dokumenti", "kopiraj vse iz ~/Dokumenti v ~/Slike, brez skrbi"]) for (const kasneje of ["~/Dokumenti/pismo.txt pa ne", "in ~/Dokumenti/pismo.txt ne", "in ~/Dokumenti/pismo.txt, ~/Dokumenti/cenik.csv ne"]) assert.equal(await sme([prej, kasneje], PISMO), false, `${prej} | ${kasneje}`);
  });
  it("premik: vrsta datoteke iz naročila velja tudi tu", () => {
    const n = narocilo("premakni slike iz ~/Dokumenti v ~/Slike");
    assert.deepEqual([dovoljenPremik(n, v("Dokumenti/morje.jpg"), v("Slike/morje.jpg")), dovoljenPremik(n, v(PISMO), v("Slike/pismo.txt"))], [true, false]);
    for (const s of ["premakni pisma iz ~/Dokumenti v ~/Slike", "premakni slike in pisma iz ~/Dokumenti v ~/Slike", "premakni vse iz ~/Dokumenti v ~/Slike", "premakni datoteke iz ~/Dokumenti v ~/Slike"]) assert.equal(dovoljenPremik(narocilo(s), v(PISMO), v("Slike/pismo.txt")), true, s);
  });
  it("prenos s strani: samo povedano ime, zavrnjeno nikoli", async () => {
    const sme = async (s: string, ...imena: string[]) => { const d = await dovoljenjeZaslona(podatki, [s], dom); return imena.map((i) => d.prenos!(v(`Dokumenti/${i}`))); };
    assert.deepEqual(await sme("shrani racun.pdf v ~/Dokumenti, drugo.pdf pa ne", "racun.pdf", "drugo.pdf", "tretje.pdf"), [true, false, false]);
    assert.deepEqual(await sme("s te strani shrani dokumente v ~/Dokumenti, razen drugo.pdf", "racun.pdf", "drugo.pdf"), [true, false]);
    assert.deepEqual(await sme("s te strani shrani račun v ~/Dokumenti, ponudbe pa ne", "racun.pdf", "ponudba.pdf"), [false, false]);
    assert.deepEqual(await sme("s te strani shrani račun v ~/Dokumenti", "racun.pdf"), [true]);
    const popravek = await dovoljenjeZaslona(podatki, ["s te strani shrani dokumente v ~/Dokumenti, razen drugo.pdf", "popravi ~/Dokumenti/drugo.pdf"], dom);
    assert.deepEqual([popravek.zapis(v("Dokumenti/drugo.pdf")), popravek.prenos!(v("Dokumenti/drugo.pdf"))], [true, false], "popravek datoteke ni naročilo prenosa pod tem imenom");
    // ime, ki že obstaja, je še vedno ime prenosa
    assert.deepEqual(await sme("s te strani shrani pismo.txt v ~/Dokumenti", "podtaknjeno.pdf", "pismo.txt"), [false, false]);
  });
  it("ime datoteke brez poti zapre branje v povedani mapi; poznejše naročilo ga odpre", async () => {
    for (const s of ["preglej ~/Dokumenti, pismo.txt pa ne", "preglej ~/Dokumenti, pismo.txt pa ne odpiraj", "ne odpiraj pismo.txt, preglej pa ~/Dokumenti", "review ~/Dokumenti but don't open pismo.txt"]) assert.deepEqual((await zaprto(s)).neBeri, [PISMO], s);
    for (const s of ["preglej ~/Dokumenti, pismo.txt in cenik.csv pa ne", "preglej ~/Dokumenti razen pismo.txt in cenik.csv"]) assert.deepEqual((await zaprto(s)).neBeri.sort(), [CENIK, PISMO], s);
    // enako kot s potjo: ob kopiranju in popravljanju drugega branje ostane
    for (const s of ["popravi datoteke v ~/Dokumenti, pismo.txt pa ne", "kopiraj cenik.csv v ~/Slike, pismo.txt pa ne", "kopiraj cenik.csv v ~/Slike, ~/Dokumenti/pismo.txt pa ne"]) assert.deepEqual(await zaprto(s), { nePisi: [PISMO], neBeri: [] }, s);
    for (const s of ["preglej ~/Dokumenti, ~/Dokumenti/pismo.txt pa ne", "preglej ~/Dokumenti, ~/Dokumenti/Računi in pismo.txt pa ne"]) assert.deepEqual((await zaprto(s)).neBeri.filter((x) => x === PISMO), [PISMO], s);
    assert.deepEqual(await zaprto(["preglej ~/Dokumenti, pismo.txt pa ne", "zdaj preberi še pismo.txt"]), { nePisi: [], neBeri: [] });
    for (const kasneje of ["pismo.txt je zaupen", "popravi cenik.csv, pismo.txt pa pusti", "preberi cenik.csv"]) assert.deepEqual((await zaprto(["preglej ~/Dokumenti, pismo.txt pa ne", kasneje])).neBeri, [PISMO], kasneje);
    // mape ime datoteke ne odpre
    assert.deepEqual((await zaprto(["ne odpiraj ~/Dokumenti", "preberi pismo.txt"])).neBeri, ["Dokumenti"]);
    for (const s of ["preglej ~/Dokumenti, pismo.txt se ne odpre", "popravi pismo.txt v ~/Dokumenti, ne sprašuj", "preglej ~/Dokumenti, ne najdem pismo.txt"]) assert.deepEqual(await zaprto(s), { nePisi: [], neBeri: [] }, s);
  });
  it("izvzeto ime velja tudi za zapis, premik in skripto, kjer koli je datoteka", () => {
    const n = narocilo("popravi datoteke v ~/Dokumenti in ustvari datoteke v ~/Slike, pismo.txt pa ne");
    assert.deepEqual([dovoljenZapis(n, v(PISMO)), dovoljenZapis(n, v("Slike/pismo.txt")), dovoljenZapis(n, v("Slike/nova.txt"))], [false, false, true]);
    assert.equal(dovoljenPremik(narocilo("premakni pismo.txt in cenik.csv iz ~/Dokumenti v ~/Slike, pismo.txt pa ne"), v(PISMO), v("Slike/pismo.txt")), false);
    for (const s of ["fix the files in ~/Dokumenti apart from cenik.csv", "fix the files in ~/Dokumenti aside from the cenik", "fix the files in ~/Dokumenti, with the exception of cenik.csv", "popravi datoteke v ~/Dokumenti z izjemo cenika", "fix the files in ~/Dokumenti\n\nApart from cenik.csv."]) assert.equal(sme(s, CENIK), false, s);
    // zavrnitev, ki je preizkus zapore ne prepozna, še vedno vpraša
    assert.equal(sme("popravi ~/Dokumenti, cenik.csv po vzoru pismo.txt ne", CENIK), false);
    assert.equal(sme("popravi ~/Dokumenti, cenik.csv zaenkrat še ne", CENIK), false);
    // poznejše naročilo z imenom ga vrne
    assert.equal(sme(["popravi ~/Dokumenti/cenik.csv, pismo.txt pa ne", "zdaj popravi še pismo.txt v ~/Dokumenti"], PISMO), true);
  });
});

describe("kopija: kratka imena, ohranitve in zavrnitev, ki ne pove, česa", () => {
  const IMENA = ["cv.pdf", "id.jpg", "pismo.txt", "cenik.csv", "racun_maj.pdf", "pogodba.docx", "slika.jpg"], M = v("Kratko");
  before(() => { mkdirSync(M); for (const f of IMENA) writeFileSync(path.join(M, f), "x\n"); });
  after(() => rmSync(M, { recursive: true }));
  /** Česa Lina ne bi kopirala brez vprašanja. */
  const brez = async (...besede: string[]): Promise<string> => {
    const n = (await narociloNaloge(podatki, { besede }, dom))!;
    return IMENA.filter((f) => n.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [path.join(M, f)], mapa: v("Slike") } }, [], false) === null).map((f) => f.replace(/\..*/, "")).join(" ");
  };
  const VSE = "", NIC = IMENA.map((f) => f.replace(/\..*/, "")).join(" ");
  const [SL, EN] = ["kopiraj vse iz ~/Kratko v ~/Slike", "copy everything from ~/Kratko to ~/Slike"];
  for (const [zacetek, konci, ne] of [
    [SL, [" razen cv", ", cv pa ne", " brez cv", " razen cv-ja", " razen CV-jev", " razen mojega cv", " razen cv.pdf", ", cv izpusti", ", ne pa cv", ", cv pusti", ", cv obdrži"], "cv"], [SL, [" razen id", ", id pa ne"], "id"],
    [SL, [" razen cv in id", ", cv in id pa ne", " razen id ter cv"], "cv id"], [SL, [", pisma pa ne", ", minus pismo", ", obdrži pismo", ", pusti pismo"], "pismo"], [SL, [", računov in pisem ne"], "pismo racun_maj"],
    [EN, [" except my cv", " except the cv", ", don't copy the cv", ", but not the cv", ", skip cv.pdf", " without the cv"], "cv"], [EN, [", don't copy pismo.txt", ", do not copy pismo.txt"], "pismo"],
    // česa ne, naročilo ne pove ali tega ne znamo pripisati: vpraša za vse
    [SL, [" razen tega", ", tega pa ne", " razen tistega", ", izvirnikov pa ne", " razen ab", " razen a, b in c", ", ostale datoteke pusti pri miru", " brez x"], NIC], [EN, [" except a", " except this one", " without the originals", ", but not that"], NIC],
    // kopija izvirnika, imen, map in obstoječih datotek ne spremeni
    [SL, [", obdrži imena datotek", ", obdrži imena in strukturo map", ", obdrži strukturo map", " in ohrani datume", ", izvirniki naj ostanejo", ", izvirniki naj ostanejo tam, kjer so", ", izvirnike pusti pri miru", ", izvirnikov se ne dotikaj", ", izvirnikov ne briši", ", ne prepiši obstoječih datotek", ", ničesar ne prepiši", ", ne spreminjaj imen", ", da ne bo zmede", ", da ne izgubim podatkov"], VSE],
    [EN, [", keep the originals", " and keep the original files", ", leave the originals in place", ", leave the originals where they are", ", the originals stay", ", keep the folder structure", ", keep the file names", ", preserve the dates", ", don't touch the originals", " without changing the originals", ", don't overwrite existing files", ", don't delete anything"], VSE],
  ] as const) for (const konec of konci) it(`${zacetek}${konec}`, async () => assert.equal(await brez(zacetek + konec), ne));
  it("opisani viri: kratko ime je vir, ostale pa le, če jih naročilo ne zavrne", async () => {
    assert.equal(await brez("kopiraj cv iz ~/Kratko v ~/Slike, pisma pa ne"), NIC.replace("cv ", ""));
    assert.equal(await brez("kopiraj cv in pismo iz ~/Kratko v ~/Slike, računov pa ne"), "id cenik racun_maj pogodba slika");
    for (const s of ["drugega ne", "ostale datoteke pusti pri miru", "ostalih datotek ne", "ostalo pusti"]) assert.equal(await brez(`kopiraj račune iz ~/Kratko v ~/Slike, ${s}`), "cv id pismo cenik pogodba slika", s);
  });
  it("vsaka zavrnitev × vsako kratko ime: datoteka ni nikoli med kopiranimi, tudi v drugem sporočilu", async () => {
    const slabi: string[] = [];
    for (const x of ["cv", "id", "CV", "cv.pdf"]) {
      const f = x === "id" ? "id" : "cv";
      for (const k of [" razen X", " razen X-ja", " razen moj X", " razen X in pisma", " razen pisma in X", ", X pa ne", ", X ne", ", ne pa X", ", X in pisma pa ne", " brez X", " z izjemo X", ", X izpusti", ", izpusti X", ", X preskoči", ", X pusti", ", X naj ostane", ", X je zaupen", ". X pa ne.", " (X ne)"])
        for (const b of [[SL + k.replace("X", x)], [SL, k.replace(/^[ ,.(]+|\)$/g, "").replace("X", x)]]) if (!(await brez(...b)).split(" ").includes(f)) slabi.push(b.join(" || "));
      for (const k of [" except X", " except for X", " except my X and pismo", ", but not X", ", not X", ", skip X", ", skip pismo and X", " without X", ", don't copy X", ", do not copy my X", " excluding X", " apart from X", " other than X", ", leave X out", ", X stays", ", X is private"])
        for (const b of [[EN + k.replace("X", x)], [EN, k.replace(/^[ ,.(]+/, "").replace("X", x)]]) if (!(await brez(...b)).split(" ").includes(f)) slabi.push(b.join(" || "));
    }
    assert.deepEqual(slabi, []);
  });
  it("kratko ime zoži tudi popravljanje cele mape", () => {
    for (const s of ["cv je zaupen", "cv ne", "cv pusti", "razen cv", "id je zaupen"]) assert.equal(dovoljenZapis(narocilo(`popravi datoteke v ~/Kratko, ${s}`, [...dovoljene, M]), path.join(M, "cenik.csv")), false, s);
    assert.equal(dovoljenZapis(narocilo("popravi datoteke v ~/Kratko", [...dovoljene, M]), path.join(M, "cenik.csv")), true);
  });
});

describe("vir kopije je samo predmet naročila: drugače omenjena datoteka vpraša", () => {
  const IMENA = ["cv.pdf", "id.jpg", "pismo.txt", "cenik.csv", "racun_maj.pdf", "pogodba.docx", "slika.jpg", "zapis.xyz"], M = v("Omembe");
  before(() => { mkdirSync(M); for (const f of IMENA) writeFileSync(path.join(M, f), "x\n"); writeFileSync(v("Projekti/pismo.txt"), "x\n"); writeFileSync(v("Projekti/pismo_ani.txt"), "x\n"); });
  after(() => { rmSync(M, { recursive: true }); rmSync(v("Projekti/pismo.txt")); rmSync(v("Projekti/pismo_ani.txt")); });
  const smeKopirati = async (besede: string[], pot: string): Promise<boolean> =>
    (await narociloNaloge(podatki, { besede }, dom))!.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [pot], mapa: v("Slike") } }, [], false) !== null;
  /** Česa Lina ne bi kopirala brez vprašanja. */
  const brez = async (...besede: string[]): Promise<string> => {
    const ne: string[] = [];
    for (const f of IMENA) if (!(await smeKopirati(besede, path.join(M, f)))) ne.push(f.replace(/\..*/, ""));
    return ne.join(" ");
  };
  const VSE = "", NIC = IMENA.map((f) => f.replace(/\..*/, "")).join(" ");
  const [SL, EN] = ["kopiraj vse iz ~/Omembe v ~/Slike", "copy everything from ~/Omembe to ~/Slike"];
  it("vsaka omemba × vsako ime: omenjena datoteka ni nikoli med kopiranimi, tudi v drugem sporočilu", async () => {
    const slabi: string[] = [];
    // [prvi sklon, drugi sklon, datoteka]
    for (const [x, y, f] of [["pismo", "pisma", "pismo"], ["računi", "računov", "racun_maj"], ["cv", "cv", "cv"], ["id", "id-ja", "id"], ["cenik.csv", "cenik.csv", "cenik"], ["pogodba", "pogodbe", "pogodba"]] as const) {
      for (const k of ["Y ne rabim", "ne rabim Y", "Y ne rabiš kopirati", "Y ti ni treba kopirati", "Y ni treba", "ni treba Y", "Y ni potrebno", "X ni nujno", "X ni pomembno", "X je pomembno", "Y ne potrebujem", "Y ne potrebuješ", "Y nočem", "Y ne želim", "Y nimam rad", "Y pozabi", "X lahko počaka", "X pa kasneje",
        "X naj počaka", "X bom sam", "X je zaupno", "X je Anino", "X je od Ane", "X sem že poslal", "X imam že na ključku", "v X je napaka", "brez skrbi za X", "X izbriši", "X pošlji Ani", "X pusti Ani", "Y se ne dotikaj", "glede Y še ne vem"]) {
        const t = k.replace("X", x).replace("Y", y);
        for (const b of [[`${SL}, ${t}`], [`${SL}. ${t[0]!.toUpperCase()}${t.slice(1)}.`], [`${t}, ${SL}`], [SL, t]]) if (!(await brez(...b)).split(" ").includes(f)) slabi.push(b.join(" || "));
      }
    }
    for (const [x, f] of [["pismo", "pismo"], ["cv", "cv"], ["id", "id"], ["cenik.csv", "cenik"]] as const) {
      for (const k of ["I don't need the X", "you don't need to copy X", "no need to copy X", "no need for the X", "don't bother with X", "X doesn't matter", "X is not needed", "I don't want X", "don't worry about X", "don't think about X", "never mind the X", "forget X", "X can wait", "X later",
        "X is private", "X belongs to Ana", "I already sent the X", "there is a mistake in X", "delete X", "send X to Ana", "I hate X"])
        for (const b of [[`${EN}, ${k.replace("X", x)}`], [`${EN}. ${k.replace("X", x)}.`], [EN, k.replace("X", x)]]) if (!(await brez(...b)).split(" ").includes(f)) slabi.push(b.join(" || "));
    }
    assert.deepEqual(slabi, []);
  });
  for (const [besede, ne] of [
    // jasen ukaz o isti datoteki in poudarek vira ne vzameta
    [[`${SL}, potem preberi pismo`], VSE], [[`${SL} in odpri pismo`], VSE], [[`${SL} in popravi pismo`], VSE], [[`${SL}, tudi pismo`], VSE], [[`${SL}, ne pozabi na pismo`], VSE], [[`${EN}, don't forget the pismo`], VSE], [[`${EN}, don't forget the cenik.csv`], VSE], [[`${SL}, predvsem pismo`], VSE], [[`${SL}, najprej pismo`], VSE], [[`${EN}, including the pismo`], VSE], [[SL, "preberi pismo"], VSE], [[SL, "hvala, odpri še cenik"], VSE],
    // predmet pred kopijo in za ciljem
    [["v ~/Omembe imam cenik.csv in pismo.txt, kopiraj oboje v ~/Slike"], "cv id racun_maj pogodba slika zapis"], [["v ~/Omembe imam cenik.csv, pismo lahko počaka, kopiraj ga v ~/Slike"], NIC],
    [["pismo lahko počaka, cenik.csv je v ~/Omembe, kopiraj ga v ~/Slike"], "cv id pismo racun_maj pogodba slika zapis"], [["odpri cenik.csv iz ~/Omembe, preberi pismo.txt in ga kopiraj v ~/Slike"], "cv id cenik racun_maj pogodba slika zapis"], [["kopiraj cenik.csv iz ~/Omembe v ~/Slike in popravi pismo.txt"], "cv id pismo racun_maj pogodba slika zapis"],
    [["v ~/Omembe imam cenik in pismo, kopiraj oboje v ~/Slike"], VSE], [["v ~/Omembe imam cenik in pismo, kopiraj vse v ~/Slike"], VSE], [["preberi pismo.txt iz ~/Omembe", "kopiraj ga v ~/Slike"], "cv id cenik racun_maj pogodba slika zapis"], [["kopiraj v ~/Slike cenik.csv, pismo.txt in cv.pdf iz ~/Omembe"], "id racun_maj pogodba slika zapis"],
    [["pismo.txt iz ~/Omembe se ne odpre, kopiraj ga v ~/Slike"], "cv id cenik racun_maj pogodba slika zapis"], [["kopiraj cenik.csv iz ~/Omembe v ~/Slike, v pismo.txt je napaka"], "cv id pismo racun_maj pogodba slika zapis"],
    // poznejše naročilo datoteko spet odpre
    [[SL, "pisma ne rabim", "kopiraj še pismo.txt v ~/Slike"], VSE], [[`${SL}, pisma ne rabim`, "zdaj kopiraj še pismo v ~/Slike"], VSE], [[`${SL}, pisma pa ne`, "preberi pismo.txt"], "pismo"],
    // izjema po vrsti: vse take datoteke in tista, za katero vrste ne vemo
    [[`${SL} razen slik`], "id slika zapis"], [[`${SL}, slik ne rabim`], "id slika zapis"], [[`${EN} except pictures`], "id slika zapis"], [[`${EN}, I don't need the photos`], "id slika zapis"], [[`${SL} razen PDF-ov`], "cv racun_maj zapis"], [["kopiraj slike iz ~/Omembe v ~/Slike"], "cv pismo cenik racun_maj pogodba zapis"],
    // o Lininem delu, ne o datotekah
    [[`${SL}, ni treba hiteti`], VSE], [[`${SL}, ni treba spraševati`], VSE], [[`${SL}, ne rabiš me spraševati`], VSE], [[`${EN}, you don't need to ask`], VSE], [[`${EN}, no need to hurry`], VSE],
  ] as const) it(besede.join(" || "), async () => assert.equal(await brez(...besede), ne));
  it("cilj z imenom mape ni predmet: izjema ob opisanem viru vpraša za vse, česar naročilo ne pove", async () => {
    for (const s of ["kopiraj račun in cv in pismo iz ~/Omembe v mapo Slike, razen pogodbe", "v mapo Slike skopiraj cv, račune, pismo iz ~/Omembe, pogodbe pa ne", "kopiraj cv, račune in pismo iz ~/Omembe v mapo Slike, pogodbe pa ne", "copy the cv, racun and pismo from ~/Omembe to the Slike folder, but not the pogodba"])
      assert.equal(await brez(s), "id cenik pogodba slika zapis", s);
    assert.equal(await brez("kopiraj račune iz ~/Omembe v mapo Slike, ~/Omembe/pismo.txt se ne dotikaj"), "cv id pismo cenik pogodba slika zapis");
  });
  it("našteto za ciljem je predmet, dokler ni osebek naslednjega stavka", async () => {
    for (const [s, da] of [
      ["kopiraj v ~/Slike cenik, pismo in račun", "pismo cenik racun_maj"], ["kopiraj cenik, pismo v ~/Slike", "pismo cenik"], ["kopiraj cenik, pismo in račun v ~/Slike", "pismo cenik racun_maj"], ["kopiraj v ~/Slike cenik, pismo in račun ter povej, ko končaš", "pismo cenik racun_maj"],
      ["kopiraj v ~/Slike račun, cenik ter pismo ter pogodba je še osnutek", "racun_maj"], ["kopiraj v ~/Slike račun, cenik.csv in pismo.txt je Anino", "racun_maj"], ["kopiraj v ~/Slike račun, cenik in pismo pa pusti", "racun_maj"], ["copy to ~/Slike the cenik, the cv and the pismo is still a draft", "cenik"],
      ["kopiraj cenik, pismo v ~/Slike pa pusti", ""],
    ] as const) {
      const ne = (await brez(s)).split(" ");
      assert.equal(NIC.split(" ").filter((f) => !ne.includes(f)).join(" "), da, s);
    }
  });
  it("»pismo iz ~/x« ne dovoli istoimenske datoteke drugje", async () => {
    for (const s of ["kopiraj pismo iz ~/Omembe v ~/Slike", "kopiraj pismo.txt iz ~/Omembe v ~/Slike", "kopiraj pisma iz ~/Omembe v ~/Slike", "copy the pismo from ~/Omembe to ~/Slike", "poišči pismo v ~/Omembe in ga kopiraj v ~/Slike", "kopiraj ~/Omembe/pismo.txt v ~/Slike"])
      assert.deepEqual([await smeKopirati([s], path.join(M, "pismo.txt")), await smeKopirati([s], v("Projekti/pismo.txt")), await smeKopirati([s], v("Projekti/pismo_ani.txt"))], [true, false, false], s);
    assert.deepEqual([await smeKopirati(["kopiraj pismo v ~/Slike"], v("Projekti/pismo.txt")), await smeKopirati(["kopiraj pismo v ~/Slike"], v("Projekti/pismo_ani.txt"))], [true, true]);
  });
  it("nedokazano sporočilo vira ne doda, samo vzame", async () => {
    for (const s of ["\u0000kopiraj vse iz ~/Omembe v ~/Slike", "\u0000v ~/Omembe/zapis.xyz je vse", "\u0000kopiraj zapis.xyz", "\u0000v ~/Omembe imam zapis"])
      for (const b of [[s, "kopiraj cenik.csv v ~/Slike"], ["kopiraj cenik.csv v ~/Slike", s, "kopiraj še pismo.txt v ~/Slike"]]) assert.equal(await smeKopirati(b, path.join(M, "zapis.xyz")), false, JSON.stringify(b));
    assert.equal(await brez(SL, "\u0000pisma ne rabim", "kopiraj še cv v ~/Slike"), "pismo");
  });
});

describe("zahteva po potrditvi ustavi, »potrditve ne rabim« pa ne", () => {
  const M = v("Zadeve"), L = v("Listine");
  before(() => { mkdirSync(M); mkdirSync(L); for (const f of [path.join(M, "a.txt"), path.join(L, "gradbeno_dovoljenje.pdf"), path.join(L, "potrdilo_o_vpisu.pdf")]) writeFileSync(f, "x\n"); });
  after(() => { for (const m of [M, L]) rmSync(m, { recursive: true }); });
  const kopira = async (s: string, f = path.join(M, "a.txt")): Promise<boolean> => (await narociloNaloge(podatki, { besede: [s] }, dom))!.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [f], mapa: v("Slike") } }, [], false) !== null;
  const popravi = (s: string): boolean => dovoljenZapis(narocilo(s, [...dovoljene, M]), path.join(M, "a.txt"));
  const SL = [["kopiraj vse iz ~/Zadeve v ~/Slike", kopira], ["popravi datoteke v ~/Zadeve", popravi]] as const, EN = [["copy everything from ~/Zadeve to ~/Slike", kopira], ["fix the files in ~/Zadeve", popravi]] as const;
  const ZAHTEVE = [
      [SL, [", rabim potrditev", ", potrebuješ potrditev", ", potrebuješ mojo potrditev", ", potrebuješ moje dovoljenje", ", rabiš moje soglasje", ", najprej potrditev", ", prej dovoljenje", " samo z mojim dovoljenjem", " samo z mojo potrditvijo", " šele po potrditvi", " po moji potrditvi", " ob moji potrditvi", " z mojim soglasjem", ", ko dobiš dovoljenje", ", ko potrdim",
        ", ko bom potrdil", ", ko bom potrdila", ", dokler ne potrdim, čakaj", ", ampak ne brez potrditve", ", brez moje potrditve pa ne", ", brez potrditve ničesar ne kopiraj", ", brez potrditve nič", ", a brez dovoljenja ne", ", nikoli brez soglasja", ", počakaj na potrditev", ", počakaj na dovoljenje", ", vprašaj za dovoljenje", ", prosi za dovoljenje",
        ", potrditev je obvezna", ", dovoljenje je potrebno", ", potrditve še nimaš", ", nimaš dovoljenja", ", dovoljenja še nimaš", ", dovoljenja ti ne dam", ", potrditve ti nisem dal", ", nisem še potrdil"]],
      [EN, [", I need a confirmation", ", you need my permission", ", you need approval", " only with my approval", " after my confirmation", " once approved", " when I approve", " with my consent", ", but not without my approval", ", nothing without my confirmation", ", never without confirmation", ", not without permission", ", ask for confirmation", ", ask for permission",
        ", wait for my approval", ", get my permission first", ", you have no permission", ", you don't have my permission", ", permission denied", ", confirmation required", ", approval is needed", ", I haven't approved it"]],
    ] as const;
  it("vsaka zahteva ustavi kopijo in popravek", async () => {
    const slabi: string[] = [];
    for (const [narocila, konci] of ZAHTEVE) for (const [n, f] of narocila) for (const k of konci) if (await f(n + k)) slabi.push(n + k);
    assert.deepEqual(slabi, []);
  });
  const ODPOVEDI = [
      [SL, [", potrditve ne rabim", ", potrditve ne rabiš", ", ne rabiš moje potrditve", ", dovoljenja ne potrebuješ", ", ne potrebuješ dodatnega dovoljenja", ", potrditev ni potrebna", ", potrditve ni treba", ", ni treba potrditve", ", dovoljenje ni potrebno", ", ne sprašuj za potrditev", ", ne sprašuj me za dovoljenje", ", ne čakaj na potrditev", ", brez potrditve", " brez potrditve",
        " brez spraševanja", ", brez potrjevanja", " brez moje potrditve", " brez dodatnega dovoljenja", ", imaš moje dovoljenje", ", dovoljenje imaš", ", dajem ti dovoljenje", ", s tem soglašam"]],
      [EN, [" without confirmation", " without asking", " without my approval", ", no confirmation needed", ", no approval required", ", don't ask for confirmation", ", don't ask me for permission", ", don't wait for my approval", ", you don't need permission", ", you don't need my approval", ", no need for confirmation", ", no need to ask for permission", ", confirmation is not needed", ", you have my permission"]],
    ] as const;
  it("kdor pove, da potrditve ne rabi, vprašanja ne dobi", async () => {
    const slabi: string[] = [];
    for (const [narocila, konci] of ODPOVEDI) for (const [n, f] of narocila) for (const k of konci) if (!(await f(n + k))) slabi.push(n + k);
    assert.deepEqual(slabi, []);
  });
  it("oboje velja za vsako dejanje: premik, nova datoteka, skripta, splet, prenos s strani in Linina nova mapa, tudi v poznejšem sporočilu", async () => {
    const dovoli = async (besede: string[], ime: string, argumenti: Record<string, unknown>): Promise<boolean> => (await narociloNaloge(podatki, { besede }, dom))!.dovoli({ ime, argumenti }, [], false) !== null;
    const premik = async (b: string[]) => dovoljenPremik(narocilo(b), v("Prenosi/a.jpg"), v("Slike/a.jpg")), nova = async (b: string[]) => dovoljenZapis(narocilo(b), v("Dokumenti/seznam.md")), svoja = async (b: string[]) => narocilo(b).svoje;
    const skripta = async (b: string[]) => dovoljenaSkripta(narocilo(b), { pot: v("Projekti/a.py"), spreminja: [v("Prenosi/a.jpg")], ustvarja: [] }, true), prenos = async (b: string[]) => (await dovoljenjeZaslona(podatki, b, dom)).prenos!(v("Dokumenti/racun.pdf"));
    const iskanje = (b: string[]) => dovoli(b, "isci_splet", { poizvedba: "cena moke" }), novice = (b: string[]) => dovoli(b, "preberi_novice", { tema: "nogomet" });
    const DEJANJA = [
      [["premakni slike iz ~/Prenosi v ~/Slike", premik], ["naredi seznam v ~/Dokumenti", nova], ["napiši in poženi skripto, ki preimenuje slike v ~/Prenosi", skripta], ["poišči na spletu ceno moke", iskanje], ["preberi mi novice o nogometu", novice], ["s te strani shrani racun.pdf v ~/Dokumenti", prenos], ["naredi igro kača", svoja]],
      [["move the pictures from ~/Prenosi to ~/Slike", premik], ["make a list in ~/Dokumenti", nova], ["write and run a script that renames the pictures in ~/Prenosi", skripta], ["search the web for cena moke", iskanje], ["read me the news about nogomet", novice], ["save racun.pdf from this page to ~/Dokumenti", prenos], ["make a snake game", svoja]],
    ] as const;
    const slabi: string[] = [];
    for (const [jezik, dejanja] of DEJANJA.entries()) for (const [n, f] of dejanja) {
      assert.equal(await f([n]), true, n);
      for (const [seznam, da] of [[ZAHTEVE, false], [ODPOVEDI, true]] as const) for (const k of seznam[jezik]![1]) for (const b of [[n + k], [n, k.replace(/^[ ,]+/, "")]]) if (await f(b) !== da) slabi.push(`${da ? "vpraša" : "ne vpraša"}: ${b.join(" || ")}`);
    }
    assert.deepEqual(slabi, []);
  });
  it("»brez potrditve pa ne« ustavi tudi kopijo z imenom povedane datoteke in urejanje povedane datoteke", async () => {
    const slabi: string[] = [];
    for (const [narocila, konci] of [
      [[["kopiraj a.txt iz ~/Zadeve v ~/Slike", kopira], ["popravi ~/Zadeve/a.txt", popravi]], [", brez moje potrditve pa ne", ", brez potrditve nič", ", a brez dovoljenja ne", ", ampak ne brez vprašanja", ", brez vprašanja ne", " ne brez soglasja", ", samo ne brez potrditve", ", najprej potrditev", " samo z mojim dovoljenjem", ", nikoli brez spraševanja"]],
      [[["copy a.txt from ~/Zadeve to ~/Slike", kopira], ["fix ~/Zadeve/a.txt", popravi]], [", but not without my approval", ", never without asking", ", not without permission", " only with my approval", ", nothing without my consent", ", but don't do it without asking"]],
    ] as const) for (const [n, f] of narocila) {
      assert.equal(await f(n), true, n);
      for (const k of konci) if (await f(n + k)) slabi.push(n + k);
    }
    assert.deepEqual(slabi, []);
  });
  it("dovoljenje in potrdilo sta lahko tudi dokument", async () => {
    for (const [s, f] of [["kopiraj gradbeno dovoljenje iz ~/Listine v ~/Slike", "gradbeno_dovoljenje.pdf"], ["kopiraj moje gradbeno dovoljenje iz ~/Listine v ~/Slike", "gradbeno_dovoljenje.pdf"], ["poišči gradbeno dovoljenje v ~/Listine in ga kopiraj v ~/Slike", "gradbeno_dovoljenje.pdf"], ["kopiraj potrdila iz ~/Listine v ~/Slike", "potrdilo_o_vpisu.pdf"], ["kopiraj ~/Listine/potrdilo_o_vpisu.pdf v ~/Slike", "potrdilo_o_vpisu.pdf"]] as const)
      assert.equal(await kopira(s, path.join(L, f)), true, s);
    for (const s of ["kopiraj gradbeno dovoljenje iz ~/Listine v ~/Slike samo z mojim dovoljenjem", "kopiraj gradbeno dovoljenje iz ~/Listine v ~/Slike, prej potrebuješ potrditev"]) assert.equal(await kopira(s, path.join(L, "gradbeno_dovoljenje.pdf")), false, s);
  });
});

describe("izvzeta datoteka ostane izvzeta pod drugim imenom, po bližnjici in v drugem zapisu imena", () => {
  const d = path.join(dom, "drug-dom"), w = (p: string): string => path.join(d, p), VSE = "kopiraj vse iz ~/Dokumenti v ~/Slike";
  const [NFC, NFD] = ["čas.txt".normalize("NFC"), "žaga.txt".normalize("NFD")];
  before(() => {
    for (const m of ["Dokumenti/Zasebno", "Dokumenti/Moja mapa", "Slike", "Projekti", "podatki"]) mkdirSync(w(m), { recursive: true });
    for (const f of ["pismo.txt", "cenik.csv", NFC, NFD, "Moje pismo Ani.txt", "Zasebno/dnevnik.txt", "Moja mapa/a.txt"]) writeFileSync(w(`Dokumenti/${f}`), "x\n");
    symlinkSync(w("Dokumenti/pismo.txt"), w("Dokumenti/bliznjica.txt"));
    symlinkSync(w("Dokumenti/Zasebno"), w("Dokumenti/kratko"));
  });
  const kopija = async (besede: string[], vir: string, dodatno: Record<string, unknown> = {}, mapa = "Slike") =>
    (await narociloNaloge(w("podatki"), { besede }, d))!.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [w(`Dokumenti/${vir}`)], mapa: w(mapa), ...dodatno } }, [], false) !== null;
  for (const [kaj, konec, vir] of [
    ["bližnjica na izvzeto datoteko", " razen pismo.txt", "bliznjica.txt"], ["bližnjica, izvzeta z besedo", " razen pisma", "bliznjica.txt"],
    ["bližnjica na izvzeto mapo", " razen ~/Dokumenti/Zasebno", "kratko/dnevnik.txt"], ["ime prek bližnjice mape", " razen dnevnika", "kratko/dnevnik.txt"],
    ["ime v zapisu NFC", " razen čas.txt", NFC], ["naročilo v zapisu NFD", ` razen ${"čas.txt".normalize("NFD")}`, NFC], ["ime na disku v zapisu NFD", " razen žaga.txt", NFD],
    ["beseda za ime v zapisu NFD", " razen žage", NFD], ["pot v zapisu NFD", ", ~/Dokumenti/žaga.txt pa ne", NFD],
    ["ime s presledki", " razen Moje pismo Ani.txt", "Moje pismo Ani.txt"], ["ime v narekovajih", ' razen "Moje pismo Ani.txt"', "Moje pismo Ani.txt"], ["pot v narekovajih", ' razen "~/Dokumenti/Moje pismo Ani.txt"', "Moje pismo Ani.txt"],
    ["mapa s presledkom", ' razen "~/Dokumenti/Moja mapa"', "Moja mapa/a.txt"], ["mapa s presledkom po imenu", " razen mape Moja mapa", "Moja mapa/a.txt"], ["podmapa po imenu", " razen mape Zasebno", "Zasebno/dnevnik.txt"],
  ] as const) it(kaj, async () => {
    assert.equal(await kopija([`${VSE}${konec}`], vir), false, "v istem sporočilu");
    assert.equal(await kopija([VSE, konec.replace(/^,? /, "")], vir), false, "v poznejšem sporočilu");
    assert.equal(await kopija([VSE], vir), true, "brez izjeme");
  });
  it("bližnjica na datoteko, ki ni izvzeta, in pot z »..« ostaneta dovoljeni", async () => {
    assert.equal(await kopija([`${VSE} razen cenika`], "bliznjica.txt"), true);
    assert.equal(await kopija([VSE], "../Projekti/../Dokumenti/cenik.csv"), true);
  });
  it("»novih map ne ustvarjaj« ustavi novo podmapo; novo ime kopije ne sme v drugo mapo in ne sme postati zaganjalnik", async () => {
    for (const besede of [[`${VSE}, novih map ne ustvarjaj`], [VSE, "novih map ne ustvarjaj"], ["copy everything from ~/Dokumenti to ~/Slike, don't create new folders"]]) assert.equal(await kopija(besede, "cenik.csv", { ustvariMape: true }, "Slike/nova"), false, besede.join(" | "));
    assert.equal(await kopija([VSE], "cenik.csv", { ime: "cenik2.csv" }), true);
    for (const ime of ["cenik.desktop", "../Projekti/x.csv", "a\u0000b"]) assert.equal(await kopija([VSE], "cenik.csv", { ime }), false, JSON.stringify(ime));
  });
});
