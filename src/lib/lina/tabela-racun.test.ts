/**
 * Tocen izracun iz tabele (izracunaj_tabelo): racuna koda, ne model. Preizkusa zapis stevil (slovenski, angleski, dvoumen), valute,
 * delno prebrano tabelo, izpuscene celice in vrstice ter to, da izracun ne pride do znanja za klice. Komentarji brez sumnikov.
 */
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ovijPodatek, preveriArgumente } from "./orkestrator.ts";
import { orodjaLine } from "./orkestrator-orodja.server.ts";
import { MAPA_PREJETIH_DATOTEK } from "./prejete-datoteke.server.ts";
import { izracunajTabelo, type TabelaRacuna, type ZahtevaRacuna } from "./tabela-racun.ts";
import { ustvariZip } from "./zunanja-koda.ts";

const csv = (s: string, skrajsano = false): TabelaRacuna => ({ vrstice: s.split("\n").map((v) => v.split(";")), skrajsano });
const racun = (t: TabelaRacuna, z: ZahtevaRacuna) => {
  const r = izracunajTabelo(t, z);
  // vsak izid in vsaka zavrnitev: besedilo orodja samo ne sme okuziti naloge in gre celo skozi ovojnico, tudi z najdaljsim imenom datoteke
  assert.deepEqual(ovijPodatek("izracunaj_tabelo", r.ok ? r.rezultat : r.napaka).vbrizg, []);
  assert.doesNotMatch(ovijPodatek("izracunaj_tabelo", `Izracun iz ${"x".repeat(255)}:\n${r.ok ? r.rezultat : r.napaka}`).besedilo, /\[odrezano\]/);
  return r.ok ? r.rezultat : `NAPAKA ${r.napaka}`;
};
/** Vrstice, ki jih vprasanje nasteje, po vrstah (A-E na koncu besedila). */
const vprasane = (r: string): Array<{ vrsta: string; st: number }> =>
  r.split("\n").filter((v) => /^[A-E] .* vrstica \d/.test(v)).flatMap((v) => [...v.slice(v.indexOf(" vrstica ")).matchAll(/(?:vrstica |, )(\d+) »/g)].map((m) => ({ vrsta: v[0]!, st: Number(m[1]) })));
const nejasne = (r: string) => vprasane(r).map((x) => `${x.vrsta}${x.st}`).join(" ");
const sestej = (celice: string[], dod: Partial<ZahtevaRacuna> = {}, glava = "Znesek") => racun(csv([glava, ...celice].join("\n")), { racun: "sestej", stolpec: "Znesek", ...dod });

describe("izracun iz tabele: denar", () => {
  it("1.234,56 + 99,90 = 1.334,46; pove upostevane vrstice", () => {
    const r = sestej(["1.234,56", "99,90"]);
    assert.match(r, /Vsota: 1\.334,46$/m);
    assert.match(r, /Upostevanih vrstic: 2/);
    assert.match(r, /Nerazumljenih celic: 0/);
    assert.match(r, /celotna tabela/i);
  });
  it("brez napak plavajoce vejice in brez izgube pri velikih zneskih", () => {
    assert.match(sestej(Array(10).fill("0,10")), /Vsota: 1,00$/m);
    assert.match(sestej(["90.071.992.547.409,93", "0,01"]), /Vsota: 90\.071\.992\.547\.409,94$/m);
    assert.match(sestej(["10,00", "-3,50", "−1,25"]), /Vsota: 5,25$/m);
  });
  it("povprecje pove zaokrozitev; najmanj in najvec pokazeta vrstico", () => {
    assert.match(sestej(["10,00", "10,00", "0,02"], { racun: "povprecje" }), /Povprecje: 6,67 \(zaokrozeno/);
    assert.match(sestej(["-10,00", "10,00", "0,01"], { racun: "povprecje" }), /Povprecje: 0,00 \(zaokrozeno/);
    assert.doesNotMatch(sestej(["1,00", "2,00"], { racun: "povprecje" }), /zaokrozeno/);
    const t = csv("Dobavitelj;Znesek\nA;9,50\nB;10,00\nC;-1,00");
    assert.match(racun(t, { racun: "najvec", stolpec: "znesek" }), /Najvec: 10,00[^\n]*B \| 10,00/);
    assert.match(racun(t, { racun: "najmanj", stolpec: "Znesek" }), /Najmanj: -1,00[^\n]*C \| -1,00/);
  });
});

describe("izracun iz tabele: zapis stevil", () => {
  it("angleski zapis in presledek kot locilo tisocic", () => {
    assert.match(sestej(["1,234.56", "99.90"]), /Vsota: 1\.334,46$/m);
    assert.match(sestej(["1 234,56", "1\u00a0000,00"]), /Vsota: 2\.234,56$/m);
  });
  it("dvoumno (1.234) brez dokaza zavrne in pove izbiro; z izbiro izracuna", () => {
    const r = sestej(["1.234", "5"]);
    assert.match(r, /^NAPAKA .*dvoumn.*1\.234.*zapis/i);
    assert.match(sestej(["1.234", "5"], { zapis: "sl" }), /Vsota: 1\.239$/m);
    assert.match(sestej(["1.234", "5"], { zapis: "en" }), /Vsota: 6,234$/m);
    assert.match(sestej(["1,234", "5"], { zapis: "en" }), /Vsota: 1\.239$/m);
  });
  it("dvoumno z dokazom v stolpcu izracuna in izbiro pove; nasprotna dokaza zavrne", () => {
    const r = sestej(["1.234", "99,90"]);
    assert.match(r, /Vsota: 1\.333,90$/m);
    assert.match(r, /1 dvoumn[^\n]*slovensk/i);
    assert.match(sestej(["1.234", "99,90", "88.50"]), /^NAPAKA .*dvoumn/i);
  });
  it("datum, ura, kolicina z enoto in slaba skupina tisocic niso znesek; DELNI IZID v prvi vrstici jih presteje in pokaze", () => {
    const r = sestej(["10,00", "2026-03-04", "4.3.2026", "25:30", "5 kos", "1.23.456"]);
    assert.match(r.split("\n")[0]!, /^DELNI IZID: 4 celic ni upostevanih \(»2026-03-04«[^\n]*- to ni vsota celega stolpca/);
    assert.match(r, /^Delna vsota brez oznake: 10,00$/m);
    assert.match(r, /^Delna vsota h:mm: 25:30$/m);
    assert.doesNotMatch(r, /^Vsota/m);
    assert.match(r, /Nerazumljenih celic: 4/);
    assert.match(racun(csv("A;Znesek\nx;\ny;1,00"), { racun: "sestej", stolpec: "Znesek" }), /Praznih celic: 1/);
  });
  it("T2: (50,00) in 20- sta negativni, 1,5E3 in 1.5e3 znanstveni zapis, odstotek je locen od zneskov", () => {
    const r = sestej(["100", "(50,00)", "20-", "1,5E3", "12%"]);
    assert.match(r, /^Vsota brez oznake valute: 1\.530,00$/m);
    assert.match(r, /^Vsota %: 12,00$/m);
    assert.match(r, /Odstotki/);
    assert.doesNotMatch(r, /DELNI/);
    assert.match(sestej(["1.5e3", "2,5E-1"]), /^Vsota: 1\.500,25$/m);
    for (const x of ["(-5)", "((5))", "5--"]) assert.match(sestej(["1", x]), /DELNI IZID: 1 celic/, x);
  });
  it("T2: nerazumljena celica da DELNI IZID tudi pri prestej s filtrom, povprecju, najmanj in najvec", () => {
    const t = csv("A;Znesek\nx;10\ny;abc\nz;20");
    for (const [racunR, ime] of [["povprecje", "Delno povprecje"], ["najmanj", "Delni najmanj"], ["najvec", "Delni najvec"]] as const) {
      const r = racun(t, { racun: racunR, stolpec: "Znesek" });
      assert.match(r.split("\n")[0]!, /^DELNI IZID: 1 celic[^\n]*»abc«[^\n]*to ni izid celega stolpca/, racunR);
      assert.match(r, new RegExp(`^${ime}: `, "m"), racunR);
    }
    const p = racun(t, { racun: "prestej", filter: [{ stolpec: "Znesek", pogoj: "vecje", vrednost: "5" }] });
    assert.match(p.split("\n")[0]!, /^DELNI IZID: 1 celic/);
    assert.match(p, /^Delno stevilo vrstic: 2$/m);
  });
  it("T4: mesec.leto in telefonska stevilka ali sifra z vodilno niclo nista tiho stevilo", () => {
    assert.match(sestej(["12.2024", "5"]), /^DELNI IZID: 1 celic[^\n]*12\.2024[^]*^Delna vsota: 5$/m);
    assert.match(sestej(["031 234 567"]), /^NAPAKA .*nobenega stevila/);
    assert.match(sestej(["0012", "5"]), /DELNI IZID: 1 celic/);
    assert.match(sestej(["1.0850", "0,5"]), /^Vsota: 1,5850$/m);
  });
  it("T5: predolgo stevilo je nerazumljeno in ne zavre izracuna", () => {
    const zacetek = Date.now();
    const r = sestej(["1," + "5".repeat(9000), ...Array(20_000).fill("12345,5"), "1E999999999", "9".repeat(61)]);
    assert.ok(Date.now() - zacetek < 5000, String(Date.now() - zacetek));
    assert.match(r, /DELNI IZID: 3 celic/);
    assert.match(r, /^Delna vsota: 246\.910\.000,00$/m);
    assert.match(sestej(["1," + "5".repeat(40), "1"]), /^Vsota: 2,5{40}$/m);
    assert.match(sestej(["0," + "5".repeat(41), "1"]), /DELNI IZID: 1 celic/);
  });
  it("nobena celica ni razumljiva = napaka, ne vsota 0", () => {
    assert.match(sestej(["a", "b"]), /^NAPAKA /);
  });
});

describe("izracun iz tabele: valute", () => {
  it("razlicnih valut ne sesteje; brez oznake je svoja vrsta", () => {
    const r = sestej(["10,00 €", "EUR 5,00", "7,00 USD", "$1.50", "3,00"]);
    assert.match(r, /Vsota EUR: 15,00/);
    assert.match(r, /Vsota USD: 8,50/);
    assert.match(r, /Znak \$ je stet kot USD/);
    assert.match(r, /Vsota brez oznake valute: 3,00/);
    assert.match(r, /valut[^\n]*niso sestete/i);
    assert.doesNotMatch(r, /25,00|26,50/);
  });
  it("valuta iz stolpca Valuta ali glave; neskladna valuta v celici ni sesteta", () => {
    const r = racun(csv("Znesek;Valuta\n10,00;EUR\n5,00;USD\n2,00 €;USD"), { racun: "sestej", stolpec: "Znesek" });
    assert.match(r, /Delna vsota EUR: 10,00/);
    assert.match(r, /Delna vsota USD: 5,00/);
    assert.match(r, /Nerazumljenih celic: 1/);
    assert.match(racun(csv("Znesek (EUR)\n10,00\n5,00"), { racun: "sestej", stolpec: "Znesek (EUR)" }), /Vsota EUR: 15,00/);
  });
});

describe("izracun iz tabele: vrstice", () => {
  const T = csv("Racuni marec\nDobavitelj;Datum;Znesek\nPapirnica;2026-03-04;1.234,56\nElektro;5.3.2026;99,90\npapirnica ;2026-04-01;0,54\nSkupaj;;1.335,00");
  it("glavo najde tudi pod naslovom, vrstico vsote izpusti in to pove", () => {
    const r = racun(T, { racun: "sestej", stolpec: "Znesek" });
    assert.match(r, /Vsota: 1\.335,00$/m);
    assert.match(r, /Izpuscene vrstice z oznako vsote: 1[^\n]*Skupaj/);
    assert.match(r, /Izid se ujema z vrstico vsote v tabeli \(vrstica 6: 1\.335,00\)/);
    const z = racun(T, { racun: "sestej", stolpec: "Znesek", zVsotami: true });
    assert.match(z, /Vsota: 2\.670,00$/m);
    assert.match(z, /Po izbiri so vstete tudi vrstice z oznako vsote: 1/);
  });
  it("zdruzi po stolpcu, filtrira po datumu in stevilu, presteje", () => {
    const r = racun(T, { racun: "sestej", stolpec: "Znesek", skupina: "Dobavitelj" });
    assert.match(r, /- Papirnica: 1\.235,10 \(2/);
    assert.match(r, /- Elektro: 99,90 \(1/);
    const f = (pogoj: string, stolpec: string, vrednost: string) => racun(T, { racun: "prestej", filter: [{ stolpec, pogoj, vrednost }] } as ZahtevaRacuna);
    assert.match(f("vsaj", "Datum", "5.3.2026"), /Stevilo vrstic: 2$/m);
    assert.match(f("manjse", "Datum", "2026-03-05"), /Stevilo vrstic: 1$/m);
    assert.match(f("vecje", "Znesek", "99,90"), /Stevilo vrstic: 1$/m);
    assert.match(f("enako", "Dobavitelj", "PAPIRNICA"), /Stevilo vrstic: 2$/m);
    assert.match(f("enako", "Znesek", "99.9"), /Stevilo vrstic: 1$/m);
    assert.match(f("vecje", "Znesek", "1.234"), /Stevilo vrstic: 1$[^]*Dvoumna vrednost filtra »1\.234«[^\n]*slovensk/m);
    assert.match(racun(csv("Znesek\n5"), { racun: "prestej", filter: [{ stolpec: "Znesek", pogoj: "vecje", vrednost: "1.234" }] }), /^NAPAKA .*dvoumn/i);
    const v = racun(T, { racun: "filtriraj", filter: [{ stolpec: "Dobavitelj", pogoj: "vsebuje", vrednost: "elek" }] });
    assert.match(v, /Elektro \| 5\.3\.2026 \| 99,90/);
    assert.doesNotMatch(v, /Papirnica/);
  });
  it("celica, ki je filter ne razume, ni tiho izpuscena", () => {
    const r = racun(csv("A;Znesek\nx;10,00\ny;okoli 50"), { racun: "sestej", stolpec: "Znesek", filter: [{ stolpec: "Znesek", pogoj: "vecje", vrednost: "5" }] });
    assert.match(r.split("\n")[0]!, /^DELNI IZID: 1 celic[^\n]*okoli 50/);
    assert.match(r, /Delna vsota: 10,00$/m);
    assert.match(r, /filtr[^\n]*1 vrstic[^\n]*okoli 50/i);
  });
  it("neznan ali podvojen stolpec je napaka s pravimi imeni; #n izbere mesto", () => {
    assert.match(racun(T, { racun: "sestej", stolpec: "Cena" }), /^NAPAKA .*Cena/);
    const d = csv("Znesek;Znesek\n1,00;2,00");
    assert.match(racun(d, { racun: "sestej", stolpec: "Znesek" }), /^NAPAKA .*#1.*#2/);
    assert.match(racun(d, { racun: "sestej", stolpec: "#2" }), /Vsota: 2,00$/m);
    assert.match(racun(csv("a;1,00\nb;2,00"), { racun: "sestej", stolpec: "#2" }), /Vsota: 3,00$/m);
  });
  it("vrstica z vec polji od glave (decimalna vejica kot locilo) ni upostevana in to pove (DELNI IZID, pregled 2 [7])", () => {
    const r = racun({ vrstice: [["A", "Znesek"], ["x", "10"], ["y", "1234", "56"]], skrajsano: false }, { racun: "sestej", stolpec: "Znesek" });
    assert.match(r, /Delna vsota: 10$/m);
    assert.match(r, /vec polji kot glava: 1/);
    assert.match(r.split("\n")[0]!, /^DELNI IZID: 1 vrstic ima vec polji kot glava/);
    assert.doesNotMatch(r, /celotna tabela/);
  });
  it("skrajsana tabela: DELNI izid na zacetku, zadnja (prerezana) vrstica ne steje", () => {
    const r = racun(csv("A;Znesek\nx;10,00\ny;20,00\nz;3", true), { racun: "sestej", stolpec: "Znesek" });
    assert.match(r.split("\n")[0]!, /DELNI/);
    assert.match(r, /Delna vsota: 30,00/);
    assert.doesNotMatch(r, /^Vsota/m);
    assert.doesNotMatch(r, /celotna tabela/i);
  });
  it("T1: cela oznaka vsote v vec jezikih se izpusti samo, ko se znesek ujema; beseda vsote v imenu podatka vprasa", () => {
    const z = (vrstice: string[][], dod: Partial<ZahtevaRacuna> = {}) => racun({ vrstice: [["I", "Z"], ...vrstice], skrajsano: false }, { racun: "sestej", stolpec: "Z", ...dod });
    for (const oznaka of ["Ukupno", "Gesamt", "Summe", "Razem", "Znesek skupaj", "Skupni znesek", "Skupna vrednost", "Total amount", "Grand total", "Skupaj (EUR)", "SKUPAJ:", "S K U P A J", "Za plačilo", "Totale", "Zwischensumme", "Seštevek", "Sub Total"]) {
      const r = z([["a", "10"], ["b", "20"], [oznaka, "30"]]);
      assert.match(r, /^Vsota: 30$/m, oznaka);
      assert.match(r, /Izpuscene vrstice z oznako vsote: 1 \(vrstica 4 »/, oznaka);
      // 31 ni 30: vprasa; potrjena vsota, ki se ne ujema, je na vrhu izida
      assert.equal(nejasne(z([["a", "10"], ["b", "20"], [oznaka, "31"]])), "A4", oznaka);
      const po = z([["a", "10"], ["b", "20"], [oznaka, "31"]], { vsoteVrstice: [4] });
      assert.match(po, /^Vsota: 30$/m, oznaka);
      assert.match(po.split("\n")[0]!, /^NEUJEMANJE: vsota upostevanih vrstic 30 ni enaka vrstici vsote v tabeli \(vrstica 4/, oznaka);
    }
    for (const oznaka of ["Amount due", "Znesek računa", "Skupaj z DDV", "Invoice total 12", "DDV 22 %", "Osnova", "Saldo", "Povprečje", "Končni znesek", "Rechnungsbetrag", "Ukupno siječanj", "Da pagare", "Σ", "Znesek", "Januar", "Q1 2024", "Merkator Rezultat", "Total Result", "Merkator Ergebnis"]) assert.equal(nejasne(z([["a", "10"], ["b", "20"], ["c", "1"], [oznaka, "7"]])), "A5", oznaka);
    const imena = [["Total Energy d.o.o.", "10"], ["Sum Up", "20"], ["Totalka", "1"], ["Krajevna skupnost", "2"], ["Vsotar", "5"]];
    assert.equal(nejasne(z(imena)), "A2 A3");
    assert.match(z(imena, { podatkiVrstice: [2, 3] }), /^Vsota: 38$/m);
    // brez oznake: vprasa o vseh naenkrat
    const brez = [["a", "10"], ["b", "20"], ["", "30"], ["c", "5"], ["d", "5"], ["", "10"], ["", "40"]];
    assert.equal(nejasne(z(brez)), "B4 B7 B8");
    const izp = z(brez, { vsoteVrstice: [4, 7, 8] });
    assert.match(izp, /^Vsota: 40$/m);
    assert.match(izp, /Po odgovoru izpuscene vrstice, ki niso podatki: 3 \(vrstica 4 [^\n]*vrstica 7 [^\n]*vrstica 8 /);
    const vsi = z(brez, { podatkiVrstice: [4, 7, 8] });
    assert.match(vsi, /^Vsota: 120$/m);
    assert.match(vsi, /^Po odgovoru so podatki: 3 \(vrstica 4 [^\n]*lastnik/m);
    assert.match(z([["a", "5"], ["b", "-5"], ["c", "0"]]), /^Vsota: 0$/m);
  });
  it("veliko skupin: izpis je omejen in pove, koliko jih manjka", () => {
    const r = racun(csv(["K;Znesek", ...Array.from({ length: 900 }, (_, i) => `kupec ${i};1,00`)].join("\n")), { racun: "sestej", stolpec: "Znesek", skupina: "K" });
    assert.ok(r.length < 7500, String(r.length));
    assert.match(r, /Vsota: 900,00$/m);
    const izpisanih = r.split("\n").filter((v) => v.startsWith("- ")).length;
    assert.match(r, new RegExp(`Ni izpisanih: ${900 - izpisanih} skupin`));
  });
});

describe("pregled 2: tabele", () => {
  const z = (vrstice: string[][], dod: Partial<ZahtevaRacuna> = {}) => racun({ vrstice: [["I", "Z"], ...vrstice], skrajsano: false }, { racun: "sestej", stolpec: "Z", ...dod });
  it("[0] 1, 2, 3, Skupaj 6: vprasa samo o vrstici 3; ko je podatek, je vsota 6 in se ujema z vrstico Skupaj", () => {
    const t = [["a", "1"], ["b", "2"], ["c", "3"], ["Skupaj", "6"]];
    assert.match(z(t), /^NAPAKA Nejasnih vrstic: 1 [^]*\nC [^\n]*vrstica 4 »c \| 3«$/);
    const r = z(t, { podatkiVrstice: [4] });
    assert.match(r, /^Vsota: 6$/m);
    assert.match(r, /Izid se ujema z vrstico vsote v tabeli/);
    assert.match(r, /Po odgovoru so podatki: 1 \(vrstica 4 »c \| 3«\)/);
    assert.match(z(t, { podatkiVrstice: [4], zVsotami: true }), /^Vsota: 12$/m);
  });
  it("[1] Skupaj januar po eni vrstici je kandidat; brez izbire neujemanje z vrstico Skupaj na vrhu", () => {
    const t = [["a", "10"], ["Skupaj januar", "10"], ["b", "25"], ["Skupaj februar", "25"], ["Skupaj", "35"]];
    assert.equal(nejasne(z(t)), "A3 A5");
    assert.match(z(t, { vsoteVrstice: [3, 5] }), /^Vsota: 35$/m);
    // odgovor, ki ne drzi z vrstico Skupaj, sprozi novo vprasanje, ne sestevanja
    assert.match(nejasne(z(t, { podatkiVrstice: [3, 5] })), /^A6/);
    assert.match(z(t, { vsoteVrstice: [6], podatkiVrstice: [2, 3, 4, 5] }).split("\n")[0]!, /^NEUJEMANJE: vsota upostevanih vrstic 70 ni enaka vrstici vsote v tabeli \(vrstica 6/);
  });
  it("[6] 5, 5, 10, 20: oba kandidata sta nastela, lastnik izbere vrstico 20", () => {
    const t = [["a", "5"], ["b", "5"], ["c", "10"], ["d", "20"]];
    assert.equal(nejasne(z(t)), "C4 C5");
    assert.equal(nejasne(z(t, { vsoteVrstice: [5] })), "C4");
    assert.match(z(t, { vsoteVrstice: [5], podatkiVrstice: [4] }), /^Vsota: 20$/m);
  });
  it("[5] neskoncne decimalke iz Excela: vsota 0,333... x 3 = 1 je kandidat", () => {
    const x = "0,333333333333333";
    assert.equal(nejasne(z([["a", x], ["b", x], ["c", x], ["d", "1"]])), "C5");
    assert.match(z([["a", x], ["b", x], ["c", x], ["Skupaj", "1"]]), /^Vsota: 0,9{15}$[^]*ujema z vrstico vsote/m);
  });
  it("[2] enako po datumu: celica z uro steje; celica, ki ni datum, da DELNI IZID", () => {
    const t = csv("D;Z\n2024-01-05;10,00\n2024-01-05 10:30;20,00\n2024-01-06;1,00\n05/01/2024;3,00");
    const r = racun(t, { racun: "sestej", stolpec: "Z", filter: [{ stolpec: "D", pogoj: "enako", vrednost: "5.1.2024" }] });
    assert.match(r, /^Delna vsota: 30,00$/m);
    assert.match(r.split("\n")[0]!, /^DELNI IZID: 1 celic[^\n]*05\/01\/2024/);
  });
  it("[3] enako po stevilu: 1.000, 1000 in 1 000 so enaki 1000; dvoumno vprasa; valuta se uposteva", () => {
    const t = csv("Z\n1.000\n1000\n1 000\n7");
    const f = (dod: Partial<ZahtevaRacuna> = {}) => racun(t, { racun: "sestej", stolpec: "Z", filter: [{ stolpec: "Z", pogoj: "enako", vrednost: "1000" }], ...dod });
    assert.match(f({ zapis: "sl" }), /^Vsota: 3\.000$/m);
    assert.match(f(), /^NAPAKA .*dvoumn/);
    const v = racun(csv("Z\n50,00 USD\n50 €\n50"), { racun: "sestej", stolpec: "Z", filter: [{ stolpec: "Z", pogoj: "enako", vrednost: "50 €" }] });
    assert.doesNotMatch(v, /USD/);
    assert.match(v, /^Vsota EUR: 50$/m);
    assert.match(v, /ne glede na valuto/);
  });
  it("[4] #n z letom v prvi vrstici ne pristeje glave; brez glave pove, katera vrstica je steta", () => {
    const t = csv("Izdelek;2024;2025\na;10;20\nb;31;40");
    assert.match(racun(t, { racun: "sestej", stolpec: "#2" }), /^Glava: Izdelek \| 2024 \| 2025 \(vrstica 1 ni podatek\)$[^]*^Vsota: 41$/m);
    assert.equal(nejasne(racun(csv("Miza;2024;2025\na;10;20\nb;31;40"), { racun: "sestej", stolpec: "#2" })), "D1");
    assert.match(racun(t, { racun: "sestej", stolpec: "2024" }), /^Vsota: 41$/m);
  });
  it("[8] velika tabela z nejasnimi celicami filtra ne preseze sklada", () => {
    const t = { vrstice: [["D", "Z"], ...Array.from({ length: 200_000 }, () => ["", "1"])], skrajsano: false };
    assert.match(racun(t, { racun: "prestej", filter: [{ stolpec: "D", pogoj: "vsaj", vrednost: "2023-01-01" }] }), /DELNI IZID: 200000 celic/);
  });
  it("[9] stolpec valute sprejme samo kode valut in najvec 30 razlicnih", () => {
    const mnogo = csv(["Z;Valuta", ...Array.from({ length: 40 }, (_, i) => `1;${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}X`)].join("\n"));
    assert.match(racun(mnogo, { racun: "sestej", stolpec: "Z" }), /^NAPAKA V tabeli je 40 razlicnih valut/);
    const r = racun(csv("Z;Valuta\n1;EUR\n2;nekaj dolgega"), { racun: "sestej", stolpec: "Z" });
    assert.match(r, /^Delna vsota EUR: 1$/m);
    assert.match(r.split("\n")[0]!, /^DELNI IZID: 1 celic/);
  });
  it("skrite vrstice Excela so stete in izid to pove", () => {
    const r = racun({ vrstice: [["Z"], ["1"], ["2"]], skrajsano: false, skriteVrstice: [2] }, { racun: "sestej", stolpec: "Z" });
    assert.match(r, /^Vsota: 3$/m);
    assert.match(r, /1 vrstic, ki so v Excelu skrite/);
  });
});

describe("zaprt svet: vsaka vrstica je podatek, vsota, glava, prazna ali nejasna", () => {
  const z = (tabela: string, dod: Partial<ZahtevaRacuna> = {}, skrajsano = false) => racun(csv(tabela.replaceAll(" / ", "\n"), skrajsano), { racun: "sestej", stolpec: "Z", ...dod });
  it("[0] beseda vsote, katere znesek se ne ujema (DDV, zaokrozitev): vprasa, po odgovoru je izid pravi in neujemanje na vrhu", () => {
    for (const [t, vsota] of [["I;Z / Miza;100,00 / Stol;200,00 / Skupaj z DDV;366,00", "300,00"], ["I;Z / a;10,33 / b;20,33 / Skupaj januar;30,67", "30,66"]] as const) {
      assert.equal(nejasne(z(t)), "A4");
      const r = z(t, { vsoteVrstice: [4] });
      assert.match(r, new RegExp(`^Vsota: ${vsota}$`, "m"));
      assert.match(r.split("\n")[0]!, /^NEUJEMANJE: [^\n]*vrstica 4 »Skupaj/);
    }
    assert.match(z("I;Z / Miza;100,00 / Stol;200,00 / Skupaj z DDV;366,00", { racun: "najvec", vsoteVrstice: [4] }), /^Najvec: 200,00 \(vrstica: Stol/m);
  });
  it("[1] valuta iz stolpca (tudi brez imena in brez glave): vsote po isti valuti kot izid; EUR in USD se nikoli ne sestejeta", () => {
    const r = z("I;Z;Valuta / a;10;EUR / b;20;USD / Skupaj EUR;10;EUR / Skupaj USD;20;USD");
    assert.match(r, /^Vsota EUR: 10\nVsota USD: 20$/m);
    assert.match(r, /oznako vsote: 2 \(vrstica 4 [^\n]*vrstica 5 /);
    for (const t of ["I;Z;Val. / a;10;EUR / b;20;USD", "a;10,00;EUR / b;20,00;USD"]) assert.match(z(t, { stolpec: "#2" }), /^Vsota EUR: 10[^\n]*\nVsota USD: 20/m, t);
    // vrednost, enaka imenu stolpca: potrjen podatek pokaze tudi stolpec valute
    assert.match(z("1;Dan;Val. / 1;16. 1. 2024;EUR", { stolpec: "1", podatkiVrstice: [2] }), /^Vsota EUR: 1$/m);
    // vsota z valuto pod zneski brez nje
    assert.match(z("I;Z / a;10 / b;20 / Skupaj;30 EUR"), /^Vsota: 30$[^]*ujema z vrstico vsote v tabeli \(vrstica 4/m);
  });
  it("[2] vsote v vec ravneh: vprasa o vseh naenkrat; neomenjena vrstica sprozi novo vprasanje, ne sestevanja", () => {
    const t = "I;Z / a;10 / b;20 / Skupaj Q1;30 / c;40 / Skupaj april;40 / d;50 / Skupaj maj;50 / Skupaj Q2;90";
    assert.equal(nejasne(z(t)), "A4 A6 A8 A9");
    assert.equal(nejasne(z(t, { vsoteVrstice: [4, 6, 8] })), "A9");
    assert.match(z(t, { vsoteVrstice: [4, 6, 8, 9] }), /^Vsota: 120$/m);
    assert.doesNotMatch(z(t, { vsoteVrstice: [4, 6, 8, 9] }), /NEUJEMANJE/);
  });
  it("[4] [5] stevilka ali leto na mestu glave: vprasa; znesek z decimalkami je podatek in izid to pove", () => {
    // »Ime« je ime stolpca, »Delavec« ni dokaz
    assert.match(z("Ime;1;2;3 / Ana;8;7;8 / Bor;8;8;0", { stolpec: "#2" }), /^Vsota: 16$/m);
    const dnevi = "Delavec;1;2;3 / Ana;8;7;8 / Bor;8;8;0";
    assert.equal(nejasne(z(dnevi, { stolpec: "#2" })), "D1");
    assert.match(z(dnevi, { stolpec: "#2", vsoteVrstice: [1] }), /^Vsota: 16$/m);
    assert.match(z(dnevi, { stolpec: "#2", podatkiVrstice: [1] }), /^Vsota: 17$/m);
    assert.match(z("Miza;10,50 / Stol;20,30", { stolpec: "#2" }), /^Tabela je brez glave: vrstica 1 »Miza \| 10,50« je ze podatek\.\nVsota: 30,80$/m);
    // naslov nad glavo, leto pod besedilom, druga vrstica glave 1 | 2 | 3
    for (const t of ["Prodaja; / Izdelek;2024 / a;10 / b;20", "Prodaja;Januar / Izdelek;2024 / a;10 / b;20"]) {
      assert.match(z(t, { stolpec: "#2" }), /^Glava: Izdelek \| 2024 \(vrstica 2 [^]*^Vsota: 30$/m, t);
      const brezImena = t.replace("Izdelek", "Majice");
      assert.equal(nejasne(z(brezImena, { stolpec: "#2" })), "D2", t);
      assert.match(z(brezImena, { stolpec: "#2", vsoteVrstice: [2] }), /^Vsota: 30$/m, t);
    }
    // ime stolpca nizje od stevilk ni glava
    assert.doesNotMatch(z("a;100 / b;200 / Znesek;300 / c;50", { stolpec: "#2" }), /^Vsota: 50$/m);
    assert.equal(nejasne(z("Izdelek;Kol;Z / 1;2;3 / a;5;10 / b;5;20")), "D2");
    // vrstica pod zneskom ni glava
    assert.equal(nejasne(z(";9 / Skupaj januar;9 / Za plačilo;9", { stolpec: "#2" })), "A2 B1");
    assert.match(z(";9 / Skupaj januar;9 / Za plačilo;9", { stolpec: "#2", vsoteVrstice: [2], podatkiVrstice: [1] }), /^Vsota: 9$/m);
    // ponovljena glava na vsaki strani
    const r = z("Izdelek;2024 / a;10 / IZDELEK;2024 / b;20", { stolpec: "2024" });
    assert.match(r, /^Vsota: 30$/m);
    assert.match(r, /Izpuscene glave in naslovi: 1 \(vrstica 3 /);
    assert.match(z("Zival;Z / Zival;Z / a;10 / b;20"), /^Vsota: 30$[^]*Izpuscene glave in naslovi: 1 \(vrstica 2 /m);
    assert.match(z("Izdelek;2024 / a;10", { stolpec: "2024", podatkiVrstice: [1] }), /^NAPAKA Vrstica 1 je glava/);
  });
  it("[6] skupina z eno vrstico, »za placilo« in samo znesek so znak ne glede na besede ob njih", () => {
    const t = "I;Z / a;10 / b;20 / Januar skupaj;30 / c;40 / Februar skupaj;40";
    assert.equal(nejasne(z(t)), "A4 A6");
    assert.match(z(t, { vsoteVrstice: [4, 6] }), /^Vsota: 70$/m);
    assert.match(z("I;Z / Miza;100,00 / Za placilo;100,00"), /^Vsota: 100,00$/m);
    assert.equal(nejasne(z("I;Z / a;10 / b;20 / ;36,60")), "B4");
    assert.equal(nejasne(z("I;Z / ;19 / ;9 / x;1")), "B2 B3");
    assert.equal(nejasne(z("Datum;I;K;Z / 1.1.2024;a;x;10,33 / 2.1.2024;b;x;20,33 / ;Merkator;;30,67")), "B4");
    assert.equal(nejasne(z("Datum;I;K;Z / 1.1.2024;a;x;10,33 / 2.1.2024;b;x;20,33 / ;Merkator;;31,90 / 3.1.2024;c;x;5,10")), "B4");
    assert.equal(nejasne(z("I;Z / a; / ;100 / Skupaj;100")), "B3");
    // edina vrstica s podatki je izpuscena zaradi odvecnega polja: vsota brez oznake je vseeno nejasna
    assert.equal(nejasne(z("I;Z / a;100;9 / ;100 / Skupaj;100")), "B3");
    assert.equal(nejasne(z("I;Z / Total Energy;10 / Sum Up;20 / Total Gas;5 / ;40")), "A2 A3 A4 B5");
    assert.equal(nejasne(z("I;K;Z / ;;107 / Total Energy;A;17 / ;;90")), "A3 B2 B4");
    assert.equal(nejasne(z("I;Z / ;107 / Total Energy;17 / ;90", { podatkiVrstice: [3] })), "B2 B4");
    // ponovljena vsota brez oznake tik pod potrjeno; enaka najemnina vsak mesec ni vsota
    assert.equal(nejasne(z("I;Z / ;389,10 / Skupaj;389,10 / ;389,10")), "C4");
    assert.equal(nejasne(z("I;Z / najem;500 / Skupaj jan;500 / najem;500 / Skupaj feb;500")), "A3 A5");
    // v enem stolpcu ali ob samih zneskih prazne celice niso znak
    assert.match(z("I;Z / ;10 / ;20 / Skupaj;30"), /^Vsota: 30$/m);
    assert.match(z("Z;Valuta / 10;EUR / 20;EUR"), /^Vsota EUR: 30$/m);
  });
  it("[7] ura se primerja kot HH:MM:SS; datum brez ure proti uri istega dne ni tiho izpuscen", () => {
    const t = "D;Z / 5.1.2024 9:05:30;10 / 5.1.2024 15:00:00;20";
    const f = (tab: string, pogoj: "vsaj" | "manjse" | "enako" | "najvec", vrednost: string) => z(tab, { filter: [{ stolpec: "D", pogoj, vrednost }] });
    assert.match(f(t, "vsaj", "5.1.2024 12:00"), /^Vsota: 20$/m);
    assert.match(f(t, "manjse", "2024-01-05 12:00"), /^Vsota: 10$/m);
    assert.match(f("D;Z / 5.1.2024 10:30;10 / 5.1.2024 10:31;20", "enako", "2024-01-05T10:30:00"), /^Vsota: 10$/m);
    assert.match(f("D;Z / 5.1.2024;10 / 6.1.2024;20", "vsaj", "5.1.2024 12:00"), /^DELNI IZID: 1 celic[^]*^Delna vsota: 20$/m);
    // cel dan: 00:00 in 23:59:59
    assert.match(f("D;Z / 5.1.2024;10 / 6.1.2024;20", "vsaj", "2024-01-05T00:00:00"), /^Vsota: 30$/m);
    assert.match(f("D;Z / 5.1.2024 25:10;10 / 5.1.2024 8:00;20", "vsaj", "4.1.2024"), /^DELNI IZID: 1 celic[^\n]*25:10/);
  });
  it("[8] prestej in filtriraj imata isti razvrscevalnik: glava, naslov, vsote", () => {
    const p = (t: string, dod: Partial<ZahtevaRacuna> = {}) => z(t, { racun: "prestej", stolpec: undefined, ...dod });
    assert.match(p("a;10,00 / b;20,00 / c;5,00"), /^Stevilo vrstic: 3$/m);
    assert.match(p("a;10,00 / b;20,00 / a;5,00", { skupina: "#1" }), /^- a: 2$/m);
    assert.equal(nejasne(p("I;Z / a;10 / b;20 / Skupaj januar;30")), "A4");
    assert.match(p("I;Z / a;10 / b;20 / Skupaj januar;30", { vsoteVrstice: [4] }), /^Stevilo vrstic: 2$/m);
    assert.match(p("Racuni 2024; / I;Z / a;10 / b;20"), /^Glava: I \| Z \(vrstica 2 ni podatek\)\nStevilo vrstic: 2$/m);
    assert.match(p("I;Z / a;10 / b;20 / Skupaj;30"), /^Stevilo vrstic: 2$/m);
    assert.equal(nejasne(p("a;10 / b;20 / c;5")), "D1");
    assert.match(p("Ime;Kraj / Ana;Celje / Bor;Koper"), /^Stevilo vrstic: 2$/m);
    assert.equal(nejasne(p("Ana;Celje / Bor;Koper / Cene;Kranj")), "D1");
    assert.match(p("Ana;Celje / Bor;Koper / Cene;Kranj", { podatkiVrstice: [1] }), /^Stevilo vrstic: 3$/m);
    assert.equal(nejasne(p("Prodaja; / a;10,00 / b;20,00 / c;5,00")), "D1");
    // opomba pod tabelo, tudi ko podatku manjka oznaka
    assert.equal(nejasne(p("I;Z / ;370,39 / b;794,86 / Skupaj;1.165,25 / * cene so v evrih;")), "B2 B5");
    // naslov nad stolpcem sifer ni glava
    assert.match(p("Prodaja; / Stvar;Kosov / 1001;10 / 1007;25"), /^Glava: Stvar \| Kosov \(vrstica 2 ni podatek\)\nStevilo vrstic: 2$/m);
    const f = p("I;Z / a;10 / b;20 / Skupaj;30", { racun: "filtriraj", filter: [{ stolpec: "Z", pogoj: "vsaj", vrednost: "20" }] });
    assert.match(f, /^- b \| 20$/m);
    assert.doesNotMatch(f, /^- Skupaj/m);
  });
  it("[9] [11] neujemanje samo, ko vrstica vsote ni enaka nobeni vsoti; dvoumen zapis 1.200 velja, ce se ujema eno od branj", () => {
    assert.doesNotMatch(z("I;Z / a;10 / Vmesna vsota;10 / b;25 / c;5 / Vmesna vsota;30"), /NEUJEMANJE/);
    assert.match(z("I;Z / a;500 / b;700 / Skupaj;1.200"), /^Vsota: 1\.200$[^]*ujema z vrstico vsote/m);
    assert.equal(nejasne(z("I;Z / a;500 / b;600 / Skupaj;1.200")), "A4");
    // vsota potrdi anglesko branje: vprasa samo za zapis, ne se za vrstico Skupaj
    const anglesko = z("I;Z / a;500 / b;1.000 / Skupaj;501");
    assert.match(anglesko, /^NAPAKA [^\n]*dvoumnih/);
    assert.equal(nejasne(anglesko), "");
    assert.match(z("I;Z / a;500 / b;600 / Skupaj;1.200", { vsoteVrstice: [4] }), /^NEUJEMANJE: vsota upostevanih vrstic 1\.100 [^]*^Vsota: 1\.100$/m);
    // vsota vmesnih vsot (zaokrozenih) je ujemanje: »Skupaj« je dokazana in ni neujemanja
    const vmesne = z("I;Z / a;10,33 / b;20,33 / Skupaj A;30,67 / c;5,00 / Skupaj B;5,00 / Skupaj;35,67", { vsoteVrstice: [4, 6] });
    assert.match(vmesne, /^Vsota: 35,66$/m);
    assert.doesNotMatch(vmesne, /NEUJEMANJE/);
  });
  it("[10] beseda vsote v drugem stolpcu sama ne izpusti podatka", () => {
    const t = "I;Nacin;Z / a;skupaj;10 / b;posebej;20 / c;skupaj;30";
    assert.equal(nejasne(z(t)), "A2 A4");
    assert.match(z(t, { podatkiVrstice: [2, 4] }), /^Vsota: 60$/m);
  });
  it("[12] 170.000 vrstic s 5 filtri; vprasanje o 20.000 vrsticah je kratko, z navodilom na zacetku, odgovor za celo vrsto velja", () => {
    const velika = { vrstice: [["I", "Z"], ...Array.from({ length: 170_000 }, (_, i) => ["a", `${i % 977},25`])], skrajsano: false };
    const filtri = (n: number): ZahtevaRacuna["filter"] => Array(n).fill({ stolpec: "Z", pogoj: "vsaj", vrednost: "0" });
    const pred = process.cpuUsage();
    assert.match(racun(velika, { racun: "sestej", stolpec: "Z", filter: filtri(5) }), /^Vsota: 83\.001\.525,00$/m);
    const { user, system } = process.cpuUsage(pred);
    // na prostem racunalniku 2 s, na obremenjenem do 9 s; kvadratni cas bi trajal minute
    assert.ok(user + system < 20_000_000, `${(user + system) / 1e6} s CPU`);
    // filter razclenjene celice ne razcleni znova: steje branja, ker cas niha z obremenitvijo
    let branj = 0;
    const stej = (c: string[]) => new Proxy(c, { get: (x, k, r) => (k === "1" && branj++, Reflect.get(x, k, r)) });
    const branjPri = (n: number) => {
      branj = 0;
      racun({ vrstice: [["I", "Z"], ...Array.from({ length: 400 }, (_, i) => stej(["a", `${i},25`]))], skrajsano: false }, { racun: "sestej", stolpec: "Z", filter: filtri(n) });
      return branj;
    };
    assert.ok(branjPri(5) - branjPri(0) <= 5 * 400);
    const skupine = { vrstice: [["I", "Z"], ...Array.from({ length: 20_000 }, () => [["a", "1,00"], ["b", "2,00"], ["", "3,00"]]).flat()], skrajsano: false };
    const v = racun(skupine, { racun: "sestej", stolpec: "Z" });
    assert.ok(v.length < 2500, String(v.length));
    assert.match(v, /^NAPAKA Nejasnih vrstic: 20000 [^\n]*Vprasaj lastnika[^]*\nB [^\n]*20000 vrstic, npr\. vrstica 4 »/);
    assert.match(v, /odgovor za prvo navedeno vrstico vrste velja za vse/);
    const odgovor = (dod: Partial<ZahtevaRacuna>) => racun(skupine, { racun: "sestej", stolpec: "Z", ...dod });
    assert.match(odgovor({ vsoteVrstice: [4] }), /^Vsota: 60\.000,00$/m);
    assert.match(odgovor({ podatkiVrstice: [4] }), /^Vsota: 120\.000,00$/m);
    // izjema je navedena posebej; odgovor za poznejso vrstico ne velja za vse
    assert.match(odgovor({ vsoteVrstice: [7], podatkiVrstice: [4] }), /^Vsota: 119\.997,00$/m);
    assert.match(odgovor({ vsoteVrstice: [7] }), /^NAPAKA Nejasnih vrstic: 19999 /);
    // 200 vrstic: nastete so vse in vprasanje gre celo skozi mejo izida orodja (8000 znakov)
    const dvesto = racun({ vrstice: [["I", "Z"], ...Array.from({ length: 200 }, (_, i) => [[`postavka z dolgim imenom ${i}`, "1,00"], [`Skupaj oddelek z dolgim imenom ${i}`, "1,00"]]).flat()], skrajsano: false }, { racun: "sestej", stolpec: "Z" });
    assert.equal(vprasane(dvesto).length, 200);
    assert.ok(dvesto.length < 7000, String(dvesto.length));
  });
  it("[13] valuta, predznak in oklepaj v poljubnem vrstnem redu", () => {
    for (const x of ["EUR (29)", "€ (29)", "(29) EUR", "(€ 29)", "-€29", "€ -29", "€-29", "29- EUR", "EUR 29-", "(29 €)"]) assert.match(sestej([x, "30 €"]), /^Vsota EUR: 1$/m, x);
    for (const x of ["-(29) €", "(-29) €", "€ 29 €", "--29", "€"]) assert.match(sestej([x, "30 €"]), /^DELNI IZID: 1 celic/, x);
  });
  it("brez besede vsote: vrtilna tabela z vsotami nad postavkami in skupine z eno vrstico", () => {
    const vrtilna = "I;Z / Alfa;30,50 / a;10,25 / b;20,25 / Beta;40,10 / c;40,10 / Skupna vsota;70,60";
    assert.equal(nejasne(z(vrtilna)), "A7 C2 C5");
    const r = z(vrtilna, { vsoteVrstice: [2, 5, 7] });
    assert.match(r, /^Vsota: 70,60$[^]*ujema z vrstico vsote/m);
    assert.equal(nejasne(z("I;Z / a;10,25 / Alfa;10,25 / b;20,10 / c;30,15 / Beta;50,25 / vse;60,50")), "C3 C6 C7");
    assert.equal(nejasne(z("I;Z / a;10,33 / b;20,33 / Januar;30,67 / c;5")), "A4 B5");
  });
  it("odgovor sprejme vsako obstojeco vrstico; neobstojeca, prazna ali dvojna vrstica ustavi izracun", () => {
    const t = "I;Z / a;10 / b;20 / ; / c;5";
    assert.match(z(t, { vsoteVrstice: [3] }), /^Vsota: 15$[^]*Po odgovoru izpuscene vrstice, ki niso podatki: 1 \(vrstica 3 /m);
    assert.match(z(t, { podatkiVrstice: [2, 5] }), /^Vsota: 35$/m);
    assert.equal(nejasne(z("I;Z / OMV;50 / Total;50 / b;5")), "A3 B4");
    assert.match(z("I;Z / OMV;50 / Total;50 / b;5", { podatkiVrstice: [3, 4] }), /^Vsota: 105$/m);
    assert.match(z("I;Z / OMV;50 / Total;50 / b;5", { vsoteVrstice: [3], podatkiVrstice: [4] }), /^Vsota: 55$/m);
    for (const n of [4, 9]) assert.match(z(t, { vsoteVrstice: [n] }), new RegExp(`^NAPAKA Vrstice ${n} v tabeli ni ali je prazna`));
    assert.match(z(t, { vsoteVrstice: [3], podatkiVrstice: [3] }), /^NAPAKA Vrstica 3 je v odgovoru hkrati/);
    // pravi filter ostane filter
    assert.match(z("I;Z / a;10 / b;20 / Skupaj z DDV;36", { filter: [{ stolpec: "I", pogoj: "enako", vrednost: "a" }], podatkiVrstice: [4] }), /^Vsota: 10$/m);
  });
});

describe("pregled 22. 12.: tabele", () => {
  const T = (s: string) => csv(s.replaceAll(" / ", "\n"));
  const z = (tabela: string, dod: Partial<ZahtevaRacuna> = {}, t: Partial<TabelaRacuna> = {}) => racun({ ...T(tabela), ...t }, { racun: "sestej", stolpec: "Znesek", ...dod });
  const vsota = (r: string) => /^(?:Delna v|V)sota[^\n]*$/m.exec(r)?.[0] ?? r.slice(0, 200);
  it("[0] davek in statistika pod postavkami: vprasa; po odgovoru je vsota prava", () => {
    const racunDavek = "Postavka;Kolicina;Znesek / Svetovanje;2;100,00 / Material;1;30,00 / Davek 22 %;;28,60";
    assert.equal(nejasne(z(racunDavek)), "A4");
    assert.equal(vsota(z(racunDavek, { vsoteVrstice: [4] })), "Vsota: 130,00");
    const statistika = "Datum;Opis;Znesek / 1.3.2026;a;10,00 / 2.3.2026;b;20,00 / 3.3.2026;c;5,00 / ;Stevilo vnosov;3 / ;Najvecji znesek;20,00";
    assert.equal(nejasne(z(statistika)), "A5 A6");
    assert.equal(vsota(z(statistika, { vsoteVrstice: [5, 6] })), "Vsota: 35,00");
    const ure = "Delavec;Ure / Ana;160 / Bor;152 / Cene;168 / Skupaj;480 / Največ;168 / Najmanj;152 / Število delavcev;3";
    assert.equal(nejasne(z(ure, { stolpec: "Ure" })), "A6 A7 A8");
    assert.match(z(ure, { stolpec: "Ure", vsoteVrstice: [6, 7, 8] }), /^Vsota: 480$[^]*ujema z vrstico vsote v tabeli \(vrstica 5/m);
    // meseci so postavke tudi, ko je pod njimi povzetek
    assert.equal(nejasne(z("Mesec;Znesek / januar;120,50 / februar;80,25 / marec;210,00 / april;99,90 / Skupaj;510,65 / Povprečje;127,66 / Max;210,00 / Min;80,25")), "A7 A8 A9");
    for (const x of ["Max", "Min.", "Mediana", "Razlika", "Proračun", "Cilj", "Ostanek proračuna", "Prenos", "Predplačilo", "Že plačano", "Delež", "Zaokrožitev", "Tax 22%", "Davčna osnova", "Prenos iz lani"]) assert.equal(nejasne(z(`Opis;Znesek / a;10,00 / b;20,50 / ${x};3,00`)), "A4", x);
  });
  it("[0] brez slovarja: vrstica pod dokazano vsoto, z manj podatki na robu ali z besedilom namesto datuma je nejasna", () => {
    assert.equal(nejasne(z("Delavec;Znesek / Ana;160 / Bor;152 / Skupaj;312 / Opazovanje;168")), "A4 B5");
    // oznaka v stolpcu datumov, razdeljena na dve celici; beseda v stolpcu kolicin ob imenu postavke ni znak
    assert.equal(nejasne(z("Datum;Delavec;Znesek / 1.3.2026;Ana;10,00 / 2.3.2026;Bor;20,50 / 3.3.2026;Ana;5,10 / Fond;ur;168,00 / 4.3.2026;Bor;7,00")), "B5");
    assert.equal(vsota(z("Opis;Kolicina;Znesek / a;1;10,00 / b;2;20,50 / c;po dogovoru;5,10")), "Vsota: 35,60");
    // znana beseda pod neznano ne skrije neznane
    assert.equal(nejasne(z("Delavec;Znesek / Ana;160 / Bor;152 / Skupaj;312 / Opazovanje;168 / Mediana;156")), "A4 A6 B5");
    assert.equal(nejasne(z("Datum;Opis;Znesek / 1.3.2026;a;10,00 / 2.3.2026;b;20,00 / ;Opazovanje;3 / ;Druga zadeva;20,00")), "B4 B5");
    assert.equal(nejasne(z("Datum;Opis;Znesek / ;Od lani;1.250,00 / 1.3.2026;a;10,00 / 2.3.2026;b;20,00")), "B2");
    // rob dela pred vsoto, tudi ko se tabela nadaljuje
    assert.equal(nejasne(z("I;Kol;Znesek / a;1;10,00 / b;2;20,00 / Dodatek;;5,50 / Skupaj;;35,50 / c;3;7,00 / d;1;8,00 / Skupaj;;15,00 / Skupaj;;50,50")), "B4");
    // prazna vrstica je tudi rob
    assert.equal(nejasne(z("I;Kol;Znesek / a;1;10,00 / b;2;20,00 / Dodatek;;5,50 / ;; / c;3;7,00 / d;1;8,00")), "B4");
    assert.equal(nejasne(z("Datum;Znesek / 1.3.2026;10,00 / 2.3.2026;20,00 / 3.3.2026;5,50 / Vnosi;3")), "B5");
    assert.equal(nejasne(z("Mesec;Znesek / januar;100,00 / februar;200,50 / marec;50,00 / Rezerva;70,00")), "B5");
    // povzetek po kategorijah: oznake se ponovijo
    assert.equal(nejasne(z("Datum;Opis;Znesek / 1.1.2026;najem;500,00 / 2.1.2026;voda;20,50 / 3.1.2026;najem;500,00 / ;najem;1.000,00 / ;voda;20,50")), "B5 B6");
    // pod vsoto, ki se ne ujema, in pod potrjenim izracunom; pod vsoto nad postavkami in pod zacetnim stanjem so podatki
    const priblizna = "Delavec;Znesek / Ana;160,33 / Bor;152,33 / Skupaj;312,67 / Fond ur;168";
    assert.equal(nejasne(z(priblizna)), "A4 B5");
    assert.equal(nejasne(z(priblizna, { vsoteVrstice: [4] })), "B5");
    assert.equal(nejasne(z("Delavec;Znesek / Ana;160 / Bor;152 / Povprečje;156 / Fond ur;168")), "A4 B5");
    // vrstica z vsemi podatki pod vsoto je nova postavka; dolg seznam pod besedo vsote v imenu ni povzetek
    assert.equal(vsota(z("I;Kol;Znesek / a;1;10,00 / b;2;20,00 / Skupaj;;30,00 / c;3;7,00")), "Vsota: 37,00");
    assert.equal(nejasne(z("I;Znesek / a;10,00 / b;20,50 / c;3,10 / d;4,20 / Total Energy;5,30 / e;1,15 / f;2,25 / g;3,70 / h;4,95")), "A6");
    assert.equal(vsota(z("Opis;Znesek / Začetno stanje;1.000,00 / a;10,00 / b;-20,50 / c;7,10", { vsoteVrstice: [2] })), "Vsota: -3,40");
    // »Total« je lahko tudi crpalka: enaka vrstica pod njim ni dokaz; vrstice, ki jih odgovor izpusti, ostanejo vprasanje
    assert.equal(nejasne(z("Opis;Znesek / OMV;50,00 / Total;50,00 / b;50,00")), "A3 B4");
    assert.equal(nejasne(z("Opis;Znesek / OMV;50,00 / Total;50,00 / b;5,00 / c;7,10", { vsoteVrstice: [3] })), "B4 B5");
    // vsota na vrhu, ki se ne ujema, ne naredi nejasnih vseh postavk pod sabo
    assert.equal(nejasne(z("Opis;Znesek / Skupaj;61,00 / a;10,00 / b;20,50 / c;7,10")), "A2");
    assert.equal(vsota(z("Opis;Znesek / Skupaj januar;30,50 / a;10,00 / b;20,50 / Skupaj februar;7,10 / c;7,10", { vsoteVrstice: [2, 5] })), "Vsota: 37,60");
    // zacetni »Prenos« na izpisku ima datum
    assert.equal(nejasne(z("Datum;Opis;Znesek / 1.1.2026;Prenos;1.000,00 / 2.1.2026;Hofer;-20,50 / 3.1.2026;Spar;-7,10")), "A2");
  });
  it("[0] brez odvecnih vprasanj: »30 min«, »Pro Max«, »Prenos sredstev«, prazna celica med vrsticami", () => {
    for (const [t, prav] of [
      ["Storitev;Trajanje;Znesek / masaža;30 min;25,00 / masaža hrbta;45 min;35,50 / nega;60 min;40,00", "100,50"],
      ["Opis;Znesek / Prenos sredstev;100,00 / plača;1.500,00 / voda;3,10", "1.603,10"],
      ["Artikel;Znesek / iPhone 15 Pro Max;1.200,00 / Pixel 9;800,00 / Galaxy S25;950,00", "2.950,00"],
      ["Datum;Opis;Znesek / 1.3.2026;Prenos sredstev;-100,00 / 2.3.2026;plača;1.500,00 / 3.3.2026;Prenos na varčevalni račun;-200,00 / 4.3.2026;Prenos;-3,00 / 5.3.2026;trgovina;-23,45", "1.173,55"],
      ["Postavka;Opomba;Znesek / a;x;10,00 / b;;20,00 / c;y;5,50 / d;;7,00", "42,50"],
      ["Šifra;Artikel;Zaloga;Min;Znesek / 1000;Miza;5;2;10,00 / 1007;Stol;6;2;20,00 / 1014;Vrata;7;;5,50", "35,50"],
      ["Datum;Opis;Znesek / 1.3.2026;najem;500,00 / 2.3.2026;voda;20,50 / 3.3.2026;;7,10", "527,60"],
      ["Oznaka;Znesek / Plan A;10,00 / Plan B;20,00 / Plan C;5,50", "35,50"],
    ] as const) assert.equal(vsota(z(t)), `Vsota: ${prav}`, t);
  });
  const ZDRUZENE = "Kategorija;Postavka;Znesek / Hrana;kruh;2,00 / ;mleko;1,00 / Prevoz;bus;5,00 / ;taxi;12,00";
  it("[1] prazne celice skupine: vrednost nad njimi velja pri zdruzenih celicah ali dokazanem vzorcu, izid to pove; tudi v filtru", () => {
    const vzorec = /za 2 praznih celic[^\n]*vrednost nad njimi/;
    for (const t of [{}, { zdruzene: [[1, 2, 0], [3, 4, 0]] as Array<[number, number, number]> }]) {
      const s = z(ZDRUZENE, { skupina: "Kategorija" }, t);
      assert.match(s, /^- Prevoz: 17,00 \(2 vrstic\)\n- Hrana: 3,00 \(2 vrstic\)$/m);
      assert.match(s, vzorec);
      assert.equal(vsota(z(ZDRUZENE, { filter: [{ stolpec: "Kategorija", pogoj: "enako", vrednost: "Hrana" }] }, t)), "Vsota: 3,00");
      assert.equal(vsota(z(ZDRUZENE, { filter: [{ stolpec: "Kategorija", pogoj: "vsebuje", vrednost: "prevoz" }] }, t)), "Vsota: 17,00");
    }
    // zdruzene celice so dokaz tudi, ko vzorec ni popoln
    const nepopoln = ZDRUZENE.replace(" / ;taxi;12,00", "");
    assert.equal(vsota(z(nepopoln, { filter: [{ stolpec: "Kategorija", pogoj: "enako", vrednost: "Hrana" }] }, { zdruzene: [[1, 2, 0]] })), "Vsota: 3,00");
    const datumi = "Datum;Postavka;Znesek / 1.3.2026;kruh;2,00 / ;mleko;1,00 / 2.3.2026;bus;5,00 / ;taxi;12,00";
    assert.equal(vsota(z(datumi, { filter: [{ stolpec: "Datum", pogoj: "enako", vrednost: "1.3.2026" }] })), "Vsota: 3,00");
    assert.equal(vsota(z(datumi, { filter: [{ stolpec: "Datum", pogoj: "vsaj", vrednost: "2.3.2026" }] })), "Vsota: 17,00");
    assert.match(z(ZDRUZENE, { racun: "prestej", stolpec: undefined, skupina: "Kategorija" }), /^- Hrana: 2$/m);
  });
  it("[1] nedokazan vzorec: oba izida in vprasanje na vrhu; ponavljajoce vrednosti pomenijo, da je prazno prazno", () => {
    const f = { filter: [{ stolpec: "Kategorija", pogoj: "enako" as const, vrednost: "Hrana" }] };
    const nepopoln = "Kategorija;Postavka;Znesek / Hrana;kruh;2,00 / ;mleko;1,00 / Prevoz;bus;5,00";
    const r = z(nepopoln, f);
    assert.match(r.split("\n")[0]!, /^DELNI IZID: 1 vrstic ima prazen stolpec »Kategorija«[^\n]*[Vv]prasaj lastnika/);
    assert.match(r, /^Vsota: 2,00$[^]*vrednost nad njimi:\nVsota: 3,00$/m);
    assert.match(z(nepopoln, { skupina: "Kategorija" }), /^- \(prazno\): 1,00 \(1 vrstic\)$[^]*vrednost nad njimi:\n[^]*^- Hrana: 3,00 \(2 vrstic\)$/m);
    // vrednosti, ki se ponovijo (odprto, placano, odprto), so lastnost vrstice in ne skupina: vzorec ni dokazan
    const status = z("Status;Kupec;Znesek / odprto;A;1,00 / ;B;2,50 / plačano;C;4,00 / ;D;8,00 / odprto;E;16,00 / ;F;32,00", { filter: [{ stolpec: "Status", pogoj: "enako", vrednost: "odprto" }] });
    assert.match(status, /^DELNI IZID: 3 vrstic ima prazen stolpec »Status«[^]*^Vsota: 17,00$[^]*vrednost nad njimi:\nVsota: 51,50$/m);
    // ena sama vrednost na vrhu ni vzorec
    assert.match(z("Kategorija;Postavka;Znesek / Hrana;kruh;2,00 / ;mleko;1,00 / ;sir;3,50", f), /^DELNI IZID: 2 vrstic[^]*^Vsota: 2,00$[^]*vrednost nad njimi:\nVsota: 6,50$/m);
    // izida sta enaka: ni vprasanja
    assert.doesNotMatch(z(nepopoln, { filter: [{ stolpec: "Kategorija", pogoj: "enako", vrednost: "Prevoz" }] }), /DELNI|nad njimi/);
    const ponovljene = "Kategorija;Postavka;Znesek / Hrana;kruh;2,00 / Hrana;mleko;1,00 / ;neznano;7,00 / Prevoz;bus;5,00";
    const p = z(ponovljene, f);
    assert.equal(vsota(p), "Vsota: 3,00");
    assert.doesNotMatch(p, /DELNI|nad njimi/);
    assert.match(p, /1 vrstic ima prazno celico/);
    assert.match(z(ponovljene, { skupina: "Kategorija" }), /^- \(prazno\): 7,00 \(1 vrstic\)$/m);
  });
  const IZPISEK = "Datum;Opis;Breme;Dobro / 1.3.2026;najem;500,00; / 2.3.2026;placa;;1.500,00 / 3.3.2026;trgovina;45,50; / 4.3.2026;vracilo;;20,00 / 5.3.2026;elektrika;60,25;";
  it("[2] prazna celica v stolpcu zneska pri filtru ni razlog za DELNI IZID; »-   €« je nic", () => {
    const filter = [{ stolpec: "Breme", pogoj: "vecje" as const, vrednost: "100" }];
    for (const [r, izid] of [["sestej", /^Vsota: 500,00$/m], ["prestej", /^Stevilo vrstic: 1$/m], ["filtriraj", /^- 1\.3\.2026 \| najem/m]] as const) {
      const x = z(IZPISEK, { racun: r, stolpec: r === "sestej" ? "Breme" : undefined, filter });
      assert.match(x, izid, r);
      assert.doesNotMatch(x, /DELNI|Deln|nad njimi/, r);
      assert.match(x, /2 vrstic ima prazno celico/, r);
    }
    assert.equal(vsota(z(IZPISEK, { stolpec: "Breme", filter: [{ stolpec: "Breme", pogoj: "enako", vrednost: "45,50" }] })), "Vsota: 45,50");
    // znesek se ne podeduje v prazno celico pod njim
    const enaka = z(IZPISEK, { racun: "prestej", stolpec: undefined, filter: [{ stolpec: "Breme", pogoj: "enako", vrednost: "45,50" }] });
    assert.match(enaka, /^Stevilo vrstic: 1$/m);
    assert.doesNotMatch(enaka, /DELNI|nad njimi/);
    const nicla = z("Postavka;Znesek / a;1.234,56 € / b;-   € / c;10,00 € / d;-");
    assert.equal(vsota(nicla), "Vsota EUR: 1.244,56");
    assert.doesNotMatch(nicla, /DELNI/);
    assert.match(nicla, /^Upostevanih vrstic: 3 od 4\. Nerazumljenih celic: 0\. Praznih celic: 1\./m);
  });
  it("[3] [4] vprasanje ponudi podatkiVrstice in primer z izjemo; [] ni odgovor; bliznjice prek filtra ni vec", () => {
    const t = ["Opis;Znesek", ...Array.from({ length: 12 }, (_, i) => `Placilo DDV ${i + 1};${100 + i},00`)].join(" / ");
    const v = z(t);
    assert.match(v, /- niso podatki: vsoteVrstice: \[stevilke\]\n- so podatki: podatkiVrstice: \[stevilke\]\n[^\n]*vse razen vrstice 13[^\n]*vsoteVrstice: \[13\]/);
    assert.match(v, /[Pp]razen seznam ni odgovor/);
    assert.match(v, /500 znakov/);
    assert.match(v, /A \[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13\]/);
    assert.doesNotMatch(v, /filter/);
    for (const x of [{ vsoteVrstice: [] }, { podatkiVrstice: [] }, { vsoteVrstice: [], podatkiVrstice: [] }]) assert.equal(z(t, x), v);
    assert.equal(nejasne(z(t, { vsoteVrstice: [8] })).split(" ").length, 11);
    assert.equal(vsota(z(t, { vsoteVrstice: [8], podatkiVrstice: [2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13] })), "Vsota: 1.160,00");
    assert.match(z(t, { filter: [{ stolpec: "podatkiVrstice", pogoj: "enako", vrednost: "A" }] }), /^NAPAKA Stolpca »podatkiVrstice« ni/);
    const banka = "Datum;Opis;Znesek / 1.3.2026;Zacetno stanje;1.000,00 / 2.3.2026;placa;1.500,00 / 3.3.2026;najem;-500,00 / 4.3.2026;trgovina;-23,45 / 31.3.2026;Koncno stanje;1.976,55";
    assert.equal(nejasne(z(banka, { vsoteVrstice: [] })), "A2 A6");
  });
  it("[5] $ prevzame edino dolarsko valuto tabele in izid to pove; dve ostaneta loceni; kn, Kč, zł, Ft, lei, din", () => {
    assert.equal(vsota(z("Item;Znesek;Currency / a;$5.00;USD / b;$7.50;USD")), "Vsota USD: 12,50");
    assert.equal(vsota(z("Item;Znesek;Currency / a;$5.00;CAD / b;7.50;CAD")), "Vsota CAD: 12,50");
    assert.match(z("Znesek / 10,00 USD / $7,50"), /^Vsota USD: 17,50$[^]*Znak \$ je stet kot USD/m);
    assert.equal(vsota(z("Item;Znesek (USD) / a;$5.00 / b;7.50", { stolpec: "Znesek (USD)" })), "Vsota USD: 12,50");
    assert.equal(vsota(z("Znesek / $5,00 / $7,50")), "Vsota $: 12,50");
    assert.match(z("Znesek / $5,00 / 1,00 USD / 2,00 CAD"), /^Vsota \$: 5,00\nVsota CAD: 2,00\nVsota USD: 1,00\n[^]*\$ je lahko CAD ali USD/m);
    assert.equal(vsota(z("Znesek / 10,00 USD / 3,00 USD", { filter: [{ stolpec: "Znesek", pogoj: "vecje", vrednost: "$5" }] })), "Vsota USD: 10,00");
    for (const [x, v] of [["kn", "HRK"], ["Kč", "CZK"], ["zł", "PLN"], ["Ft", "FT"], ["lei", "LEI"], ["din", "DIN"]]) assert.equal(vsota(z(`Opis;Znesek / a;10,00 ${x} / b;5,00 ${x}`)), `Vsota ${v}: 15,00`, x);
    // oznaka standarda ni znesek v dinarjih
    assert.match(z("Vijak;Znesek / a;DIN 912 / b;5,00"), /^DELNI IZID: 1 celic/);
  });
  it("[6] vsi minusi ob stevilki; sam pomisljaj je prazna celica", () => {
    for (const m of ["-", "–", "—", "‑", "‐", "‒", "−", "－", "﹣"]) {
      for (const x of [`${m}5,00`, `${m} 5,00`, `5,00${m}`, `€ ${m}5,00`.replace("€ ", "")]) assert.equal(vsota(z(`Opis;Znesek / a;${x} / b;10,00 / c;${m}3,00`)), "Vsota: 2,00", x);
      assert.match(z(`Opis;Znesek / a;5,00 / b;${m}`), /^Vsota: 5,00$[^]*Praznih celic: 1/m, m);
      assert.equal(vsota(z(`Opis;Znesek / a;1E${m}3 / b;2`)), "Vsota: 2,001", m);
    }
    // razpon ni znesek
    assert.match(z("Opis;Znesek / a;10–20 / b;5,00"), /^DELNI IZID: 1 celic/);
  });
  it("[7] vec tabel v listu: vprasa, stevilka naslova pomeni celo tabelo; naslove brez zneska izid imenuje", () => {
    const dve = "Prihodki; / Datum;Znesek / 1.1.2026;10,00 / 2.1.2026;20,50 / ; / Odhodki; / Datum;Znesek / 3.1.2026;5,00 / 4.1.2026;7,00";
    assert.equal(nejasne(z(dve)), "E1 E6");
    assert.match(z(dve), /^E [^\n]*vrstica 1 »Prihodki \| vrstice 1-4«, 6 »Odhodki \| vrstice 6-9«/m);
    assert.equal(vsota(z(dve, { podatkiVrstice: [1, 6] })), "Vsota: 42,50");
    const ena = z(dve, { podatkiVrstice: [1], vsoteVrstice: [6] });
    assert.equal(vsota(ena), "Vsota: 30,50");
    assert.match(ena, /Po odgovoru vstete tabele: »Prihodki« \(vrstice 1-4\); izpuscene: »Odhodki« \(vrstice 6-9\)\./);
    assert.equal(vsota(z(dve, { podatkiVrstice: [6], vsoteVrstice: [1] })), "Vsota: 12,00");
    // glava in naslov nista podatek: samo to ne pove, katera tabela steje
    assert.equal(nejasne(z(dve, { vsoteVrstice: [6] })), "E1 E6");
    // stolpec po mestu: stevilka glave je cela tabela, tudi ko je glava brez obicajnih imen ali ze odgovorjena kot »ni podatek«
    for (const g of ["Stvar;Vrednost (EUR)", "Datum;Znesek"]) {
      const t = `${g} / 1.1.2026;10,00 / Skupaj;10,00 / ${g} / 3.1.2026;5,00 / Skupaj;5,00`;
      assert.equal(nejasne(z(t, { stolpec: "#2" })), "E1 E4", g);
      assert.equal(vsota(z(t, { stolpec: "#2", podatkiVrstice: [1, 4], vsoteVrstice: [1] })).slice(-5), "15,00", g);
    }
    assert.equal(nejasne(z(dve, { podatkiVrstice: [1] })), "E6");
    assert.equal(nejasne(z(dve, { racun: "prestej", stolpec: undefined, filter: [{ stolpec: "Znesek", pogoj: "vecje", vrednost: "1" }] })), "E1 E6");
    // brez naslova: vsaka tabela ima svojo vrstico Skupaj
    const vsoti = "Datum;Znesek / 1.1.2026;10,00 / 2.1.2026;20,50 / Skupaj;30,50 / Datum;Znesek / 3.1.2026;5,00 / 4.1.2026;7,00 / Skupaj;12,00";
    assert.equal(nejasne(z(vsoti)), "E1 E5");
    assert.equal(vsota(z(vsoti, { podatkiVrstice: [1, 5] })), "Vsota: 42,50");
    // vsota prve tabele ne naredi nejasnih vrstic druge
    assert.equal(vsota(z("Prihodki; / Opis;Znesek / a;10,00 / b;20,50 / Skupaj;30,50 / Odhodki; / Opis;Znesek / c;5,00 / d;7,10", { podatkiVrstice: [1, 6] })), "Vsota: 42,60");
    // druga glava v stolpcu zneska
    assert.equal(nejasne(z("Datum;Znesek / 1.1.2026;10,00 / 2.1.2026;20,50 / Datum;Odhodek / 3.1.2026;5,00 / 4.1.2026;7,00")), "E1 E4");
    // glava dvakrat zapored in imena v dveh vrsticah glave niso druga tabela
    assert.equal(vsota(z("Datum;Znesek / Datum;Znesek / 1.1.2026;10,00")), "Vsota: 10,00");
    assert.equal(vsota(z("Postavka;Znesek / Opis;neto / a;10,00 / b;5,50")), "Vsota: 15,50");
    // glava na vsaki strani, tudi pod »Stran 2«, je ista tabela
    for (const t of ["Datum;Znesek / 1.1.2026;10,00 / Datum;Znesek / 2.1.2026;20,50", "Datum;Znesek / 1.1.2026;10,00 / Stran 2; / Datum;Znesek / 2.1.2026;20,50", "Izpis 1/2; / Datum;Znesek / 1.1.2026;10,00 / Izpis 2/2; / Datum;Znesek / 2.1.2026;20,50"]) assert.equal(vsota(z(t)), "Vsota: 30,50", t);
    assert.equal(vsota(z("Datum;Znesek;Valuta / 1.1.2026;10,00;EUR / Datum;Znesek;Valuta / 2.1.2026;20,50;EUR")), "Vsota EUR: 30,50");
    assert.equal(nejasne(z("Leto 2024/25; / Datum;Znesek / 1.1.2025;10,00 / Leto 2025/26; / Datum;Znesek / 2.1.2026;20,50")), "E1 E4");
    const razdelki = z("Datum;Znesek / Prihodki; / 1.1.2026;10,00 / 2.1.2026;20,50 / Odhodki; / 3.1.2026;5,00");
    assert.equal(vsota(razdelki), "Vsota: 35,50");
    assert.match(razdelki, /Vrstice samo z besedilom, brez zneska: 2 \(vrstica 2 »Prihodki«, vrstica 5 »Odhodki«\)/);
  });
  it("dodatno: stevilke vrstic so Excelove (atribut r), v vprasanju, izidu in odgovoru", () => {
    const x = { vrstice: [["Racun", ""], ["Opis", "Znesek"], ["Miza", "100"], ["Stol", "30"], ["DDV 22 %", "28.6"], ["Dostava", "5"]], skrajsano: false, zacetkiListov: [0], besedilneStevilke: [], stevilkeVrstic: [1, 3, 4, 5, 6, 7] };
    const f = (dod: Partial<ZahtevaRacuna> = {}) => racun(x, { racun: "sestej", stolpec: "Znesek", ...dod });
    assert.equal(nejasne(f()), "A6 B7");
    assert.match(f({ vsoteVrstice: [6], podatkiVrstice: [7] }), /^Glava: Opis \| Znesek \(vrstica 3 ni podatek\)\nVsota: 135$/m);
    assert.match(f({ vsoteVrstice: [2] }), /^NAPAKA Vrstice 2 v tabeli ni ali je prazna/);
    assert.doesNotMatch(f(), /praznih vrstic Excela/);
    // bralnik brez stevilk vrstic: vprasanje to pove
    assert.match(racun({ ...x, stevilkeVrstic: undefined }, { racun: "sestej", stolpec: "Znesek" }), /ne stejejo praznih vrstic Excela[^]*vrstica 5 »DDV/);
  });
  it("dodatno: NEUJEMANJE samo z vrstico sestevka, ne z davkom, povprecjem ali stanjem", () => {
    for (const [t, vsoteVrstice, prav] of [
      ["Opis;Znesek / Miza;100,00 / Stol;200,00 / DDV 22 %;66,00", [4], "300,00"],
      ["Delavec;Znesek / Ana;160,00 / Bor;152,00 / Povprečje;156,00", [4], "312,00"],
      ["Datum;Opis;Znesek / 1.3.2026;Začetno stanje;1.000,00 / 2.3.2026;plača;1.500,00 / 3.3.2026;najem;-500,00 / 31.3.2026;Končno stanje;2.000,00", [2, 5], "1.000,00"],
      ["Opis;Znesek / Miza;100,00 / Stol;200,00 / DDV 22 %;66,00 / Za plačilo;366,00", [4, 5], "300,00"],
    ] as const) {
      const r = z(t, { vsoteVrstice: [...vsoteVrstice] });
      assert.equal(vsota(r), `Vsota: ${prav}`, t);
      assert.doesNotMatch(r, /NEUJEMANJE/, t);
    }
    assert.match(z("Opis;Znesek / Miza;100,00 / Stol;200,00 / DDV 22 %;66,00 / Za plačilo;370,00", { vsoteVrstice: [4, 5] }), /^NEUJEMANJE: [^\n]*vrstica 5/);
  });
  it("dodatno: povzetek nad tabelo ni glava", () => {
    const status = "Status;poslano;; / Št.;Kupec;Status;Znesek / 1;Ana;odprto;10,00 / 2;Bor;poslano;20,00 / 3;Cene;odprto;5,00";
    assert.match(z(status, { racun: "prestej", stolpec: undefined, filter: [{ stolpec: "Status", pogoj: "enako", vrednost: "odprto" }] }), /^Glava: Št\. \| Kupec[^]*^Stevilo vrstic: 2$/m);
    assert.equal(vsota(z("Račun;2026-014; / Znesek;158,60; / ;; / Zap. št.;Postavka;Znesek / 1;Miza;100,00 / 2;Stol;58,60")), "Vsota: 158,60");
    // edino ime je v povzetku: zapisane zneske pove, ne sesteje zaporednih stevilk
    assert.match(z("Znesek;158,60; / Zap. št.;Postavka;Cena / 1;Miza;100,00 / 2;Stol;58,60"), /^NAPAKA [^\n]*vrstica 1 »Znesek \| 158,60« ni glava/);
    // ime stolpca je stevilka, ki je tudi v podatkih: glava je prva
    assert.equal(vsota(z("7;Izdelek / 5;a / 7;b", { stolpec: "7" })), "Vsota: 12");
    // ime stolpca je lahko stevilo z decimalkami (stopnja davka)
    assert.equal(vsota(z("Postavka;0,22;0,095 / a;1,00;2,00 / b;3,50;4,00", { stolpec: "0,22" })), "Vsota: 4,50");
    // enako mocni razlicni vrstici: izbere lastnik z mestom
    assert.match(z("Status;poslano / Narocilo;Status / N-1;odprto / N-2;poslano", { racun: "prestej", stolpec: undefined, filter: [{ stolpec: "Status", pogoj: "enako", vrednost: "odprto" }] }), /^NAPAKA [^\n]*vrsticah 1 [^\n]*2 [^\n]*#1/);
  });
  it("dodatno: beseda vsote, ki jo ima vecina celic stolpca, ob drugi oznaki ni znak", () => {
    assert.equal(vsota(z("Artikel;Stopnja;Znesek / Miza;DDV 22 %;100,00 / Kruh;DDV 9,5 %;2,50 / Stol;DDV 22 %;35,00 / Moka;DDV 9,5 %;1,20")), "Vsota: 138,70");
    assert.equal(vsota(z("Artikel;Vrsta cene;Znesek / Miza;neto;100,00 / Kruh;neto;2,50 / Stol;neto;35,00")), "Vsota: 137,50");
    // vsota v isti tabeli je se vedno vsota, druga beseda (bruto) pa znak
    assert.match(z("Artikel;Stopnja;Znesek / Miza;DDV 22 %;100,00 / Kruh;DDV 9,5 %;2,50 / Stol;DDV 22 %;35,00 / Skupaj;DDV;137,50"), /^Vsota: 137,50$/m);
    assert.equal(nejasne(z("Artikel;Vrsta cene;Znesek / Miza;neto;100,00 / Kruh;neto;2,50 / Stol;neto;35,00 / Stol;bruto;42,70")), "A5");
    // beseda v stolpcu z imeni ali v manj kot treh cetrtinah vrstic ostane znak
    assert.equal(nejasne(z("Opis;Nacin;Znesek / A skupaj;gotovina;10,00 / B skupaj;kartica;20,50 / C skupaj;gotovina;5,00")), "A2 A3 A4");
    assert.equal(nejasne(z("Opis;Vrsta;Nacin;Znesek / a;neto;x;10,00 / b;x;skupaj;20,50 / c;neto;x;5,00 / d;x;skupaj;7,00")), "A2 A3 A4 A5");
    // edina oznaka: skupine z eno vrstico
    assert.equal(nejasne(z("Opis;Znesek / a;10,00 / A skupaj;10,00 / b;5,00 / B skupaj;5,00 / c;6,00 / C skupaj;6,00")), "A3 A5 A7");
  });
  it("dodatno: ure v obliki 7:30 so trajanje: sestevek h:mm, vrstica Skupaj, filter, povprecje", () => {
    const u = "Datum;Delavec;Ure / 1.3.2026;Ana;7:30 / 2.3.2026;Bor;8:00 / 3.3.2026;Ana;6:15";
    const f = (t: string, dod: Partial<ZahtevaRacuna> = {}) => z(t, { stolpec: "Ure", ...dod });
    assert.equal(vsota(f(u)), "Vsota h:mm: 21:45");
    assert.match(f(`${u} / Skupaj;;21:45`), /^Vsota h:mm: 21:45$[^]*ujema z vrstico vsote v tabeli \(vrstica 5: 21:45\)/m);
    assert.equal(nejasne(f(`${u} / Skupaj;;21:50`)), "A5");
    assert.match(f(u, { racun: "povprecje" }), /^Povprecje h:mm: 7:15$/m);
    assert.match(f(u, { racun: "najvec" }), /^Najvec h:mm: 8:00 \(vrstica: 2\.3\.2026/m);
    assert.match(f(u, { skupina: "Delavec" }), /^- Ana \[h:mm\]: 13:45 \(2 vrstic\)$/m);
    assert.equal(vsota(f(u, { filter: [{ stolpec: "Ure", pogoj: "vsaj", vrednost: "7:30" }] })), "Vsota h:mm: 15:30");
    assert.match(f(u, { filter: [{ stolpec: "Ure", pogoj: "vsaj", vrednost: "7" }] }), /^NAPAKA [^\n]*7:00/);
    assert.equal(vsota(f("Ure / 07:30:30 / 0:29:30 / -1:00")), "Vsota h:mm: 7:00");
    assert.match(f("Ure / 7:30 / 8"), /^Vsota h:mm: 7:30\nVsota brez oznake: 8\n[^]*niso sestet/m);
    assert.match(f("Ure / 7:75 / 8:00"), /^DELNI IZID: 1 celic[^\n]*7:75/);
  });
});

describe("pregled 22. 12., tretji krog: tabele", () => {
  const z = (tabela: string, dod: Partial<ZahtevaRacuna> = {}, t: Partial<TabelaRacuna> = {}) => racun({ ...csv(tabela.replaceAll(" / ", "\n")), ...t }, { racun: "sestej", stolpec: "Znesek", ...dod });
  const vsota = (r: string) => /^(?:Delna v|V)sota[^\n]*$/m.exec(r)?.[0] ?? r.slice(0, 200);
  const izpisek = (vrstica: string, glava = "Datum;Opis;Znesek") => `${glava} / 1.3.2026;Plača;1.500,00 / 2.3.2026;Najem;-500,00 / 3.3.2026;Trgovina;-80,10 / ${vrstica}`;
  it("[0] prenos, stanje in statistika ob datumu, kratkem datumu ali dodatnem stolpcu: vprasa", () => {
    for (const x of ["Prenos v april", "Prenos stanja", "Prenos salda", "Prenos v novo leto", "Konec meseca", "Zaključek leta", "Balance", "Najvišji znesek", "Število transakcij marec", "Št. postavk", "Povpr.", "Max", "Prenos"]) {
      assert.equal(nejasne(z(izpisek(`31.3.2026;${x};1.920,00`))), "A5", x);
      for (const d of ["31.3.26", "31.3.", "31/3/2026"]) assert.equal(nejasne(z(`Datum;Opis;Znesek / ${d.replace("31", "1")};Plača;1.500,00 / ${d.replace("31", "2")};Najem;-500,00 / ${d};${x};1.920,00`)), "A4", `${x} ${d}`);
      assert.equal(nejasne(z(`Datum;Dan;Opis;Znesek / 1.3.2026;nedelja;Plača;1.500,00 / 2.3.2026;ponedeljek;Najem;-500,00 / 31.3.2026;torek;${x};1.920,00`)), "A4", x);
      assert.equal(nejasne(z(`Opis;Znesek / Plača;1.500,00 / Najem;-500,00 / ${x};1.920,00`)), "A4", x);
    }
    // kratek datum velja kot poln: edina oznaka ob njem je lahko tudi cilj ali popust
    for (const leto of ["2026", "26", ""]) assert.equal(nejasne(z(`Datum;Opis;Znesek / 1.3.${leto};Plača;1.500,00 / 2.3.${leto};Najem;-500,00 / 31.3.${leto};Cilj;2.000,00`)), "A4", leto);
    assert.equal(nejasne(z("Datum;Opis;Znesek / 1.3.2026;Prenos iz februarja;1.000,00 / 2.3.2026;Plača;1.500,00 / 3.3.2026;Najem;-500,00")), "A2");
    // vec takih vrstic zapored
    assert.equal(nejasne(z(izpisek("31.3.2026;Najvišji znesek;1.500,00 / 31.3.2026;Najnižji znesek;80,10"))), "A5 A6");
    assert.equal(vsota(z(izpisek("31.3.2026;Prenos v april;1.920,00"), { vsoteVrstice: [5] })), "Vsota: 919,90");
  });
  it("[0] brez odvecnih vprasanj: navaden prenos, opomba »plačano«, ime izracuna sredi izpiska", () => {
    for (const t of [
      izpisek("31.3.2026;Prenos na varčevalni račun;-19,90"), izpisek("31.3.2026;Prenos na Majo;-19,90"), izpisek("31.3.2026;New Balance;-19,90"),
      "Datum;Opis;Znesek / 1.3.2026;Plača;1.500,00 / 2.3.2026;Popust trgovina;-600,00 / 3.3.2026;Trgovina;-0,10",
      "Datum;Opis;Znesek;Opomba / 1.3.2026;Plača;1.500,00; / 2.3.2026;Najem;-580,10; / 3.3.2026;Kava;-20,00;plačano", "Datum;Kupec;Status;Znesek / 1.3.2026;Ana;odprto;900,00 / 2.3.2026;Bor;odprto;19,90 / 3.3.2026;Cene;plačano;-20,00",
      "Račun;Znesek / Gostovanje;900,00 / Domena;19,90 / Št. 7;-20,00", "Datum;Opis;Dodatno;Znesek / 1.3.2026;Plača;;1.500,00 / 2.3.2026;Najem;;-580,10 / 3.3.2026;Kava;razlika;-20,00",
      "Kupec;Vrstica;Znesek / Ana;razlika;900,00 / Bor;doplačilo;19,90 / Cene;razlika;-20,00",
    ]) assert.match(vsota(z(t)), /^Vsota: (?:899,90|900,00)$/, t);
    // ob imenu postavke so to njene lastnosti
    for (const [t, prav] of [
      ["Postavka;Status;Znesek / Kabel;avans;566,09 / Les;odprto;120,71 / Opeka;plan;110,08", "796,88"], ["Postavka;Faza;Znesek / Kabel;izvedba;120,71 / Les;izvedba;80,50 / Opeka;plan;110,08", "311,29"],
      ["Postavka;Način plačila;Znesek / Kava;gotovina;2,50 / Malica;kartica;8,10 / Najem;prenos;500,00", "510,60"], ["Kupec;Status;Znesek / Ana;dolg;10,00 / Bor;poravnano;25,50 / Cene;poravnano;30,20", "65,70"],
    ] as const) assert.equal(vsota(z(t)), `Vsota: ${prav}`, t);
  });
  const PRORACUN = "Kategorija;Postavka;Znesek / Stanovanje;;600 / ;Najem;500 / ;Elektrika;100 / Hrana;;300 / ;Trgovina;250 / ;Restavracije;50 / Prevoz;;120 / ;Gorivo;100 / ;Parkirnina;20";
  it("dodatno 1: vsota skupine nad postavkami po zgradbi tabele, tudi pri okroglih in neujemajocih se zneskih", () => {
    assert.equal(nejasne(z(PRORACUN)), "C2 C5 C8");
    assert.match(z(PRORACUN), /^C znesek je vsota drugih vrstic ali vrstica stoji nad svojimi postavkami \(/m);
    const odgovor = { vsoteVrstice: [2, 5, 8] };
    assert.equal(vsota(z(PRORACUN, odgovor)), "Vsota: 1.020");
    // oznaka potrjene vsote velja za postavke pod njo
    assert.match(z(PRORACUN, { ...odgovor, skupina: "Kategorija" }), /^- Stanovanje: 600 \(2 vrstic\)\n- Hrana: 300 \(2 vrstic\)\n- Prevoz: 120 \(2 vrstic\)$/m);
    // »Skupaj« na dnu v stolpcu skupin ni skupina
    assert.match(z(`${PRORACUN} / Skupaj;;1.020`, { vsoteVrstice: [2, 5, 8, 11], skupina: "Kategorija" }), /^Glava:[^]*\n- Stanovanje: 600 \(2 vrstic\)\n- Hrana: 300 \(2 vrstic\)\n- Prevoz: 120 \(2 vrstic\)$/);
    assert.equal(nejasne(z(PRORACUN.replace(";;600", ";;610"))), "C2 C5 C8");
    assert.equal(nejasne(z("Enota;Kategorija;Postavka;Znesek / Dom;Stanovanje;;600 / Dom;;Najem;400 / Dom;;Elektrika;150 / Dom;Hrana;;300 / Dom;;Trgovina;250")), "C2 C5");
    assert.equal(nejasne(z("Kategorija;Postavka;Jan;Feb / Stanovanje;;600;500 / ;Najem;500;400 / ;Elektrika;100;100 / Hrana;;300;200 / ;Trgovina;300;200", { stolpec: "Feb" })), "C2 C5");
    // vec ravni; datum namesto kategorije; vsota pod postavkami
    assert.equal(nejasne(z("A;B;C;Znesek / Dom;;;900 / ;Stroški;;600 / ;;Najem;500 / ;;Elektrika;100 / ;Oprema;;300 / ;;Miza;300")), "C2 C3 C6");
    assert.equal(nejasne(z("Datum;Nacin;Znesek / 1.3.2026;;300 / ;gotovina;100 / ;kartica;200 / 2.3.2026;;50 / ;gotovina;50")), "C2 C5");
    assert.equal(nejasne(z("Datum;Nacin;Znesek / ;gotovina;100 / ;kartica;210 / 1.3.2026;;300 / ;gotovina;50 / 2.3.2026;;50")), "C4 C6");
    // oznaka se v postavkah ponovi: odloci ujemanje vseh skupin
    assert.equal(nejasne(z("Delavec;Datum;Znesek / Ana;;16 / Ana;1.3.2026;8 / Ana;2.3.2026;8 / Bor;;12 / Bor;1.3.2026;8 / Bor;2.3.2026;4")), "C2 C5");
    // vsoti skupine manjka samo kolicina; clanarina z enakimi zneski in praznimi meseci ni skupina
    assert.equal(nejasne(z("Postavka;Kol;Znesek / Pohistvo;;30 / Miza;1;10 / Stol;2;20 / Drugo;;15 / Klop;3;15")), "C2 C5");
    assert.equal(vsota(z("Član;Znesek;Feb;Mar / Ana;10,00;10,00; / Bor;10,00;;10,00 / Cene;10,00;10,00; / Eva;10,00;;10,00")), "Vsota: 40,00");
    assert.equal(vsota(z("Član;Feb;Znesek / Ana;;10,00 / Bor;10,00;10,00 / Cene;;10,00 / Eva;10,00;10,00")), "Vsota: 40,00");
    // zamik ali alineja v edinem stolpcu z oznako
    for (const a of ["  ", "- ", "• "]) assert.equal(nejasne(z(`Postavka;Znesek / Stanovanje;600 / ${a}Najem;500 / ${a}Elektrika;100 / Hrana;300 / ${a}Trgovina;250 / ${a}Kava;50`)), "C2 C5", a);
    // ostevilcen predracun: 1. je vsota 1.1 in 1.2; navadne zaporedne stevilke in kolicine 1 in 1.5 niso
    assert.equal(nejasne(z("St.;Postavka;Znesek / 1.;Dela;600 / 1.1;Rusenje;500 / 1.2;Odvoz;100 / 2.;Material;300 / 2.1;Les;300")), "C2 C5");
    assert.equal(nejasne(z("St.;Postavka;Znesek / 1;Dela;600 / 1.1.;Rusenje;500 / 1.1.1.;Kladivo;500 / 1.2.;Odvoz;100")), "C2 C3");
    for (const t of ["St.;Postavka;Znesek / 1.;Miza;600 / 2.;Stol;500 / 3.;Klop;90", "Kol;Postavka;Znesek / 1;Miza;600 / 1.5;Les;500 / 2;Klop;90", "Kol;Postavka;Znesek / 1;Miza;600 / 2.5;Les;590", "St.;Postavka;Znesek / 1.1;Miza;600 / 1.2;Stol;500 / 2.1;Klop;90"]) assert.equal(vsota(z(t)), "Vsota: 1.190", t);
    // zdruzene kategorije, neobvezna opomba in alineje povsod niso vsote
    for (const [t, prav] of [["Kategorija;Postavka;Znesek / Hrana;kruh;200 / ;mleko;100 / Prevoz;bus;500 / ;taxi;1200", "2.000"], ["Postavka;Opomba;Znesek / Miza;;300 / Stol;nujno;100 / Omara;;250 / Klop;bela;80", "730"], ["Oddelek;Postavka;Znesek / Uprava;;500 / Prodaja;oglasi;200 / ;pot;120", "820"], ["Postavka;Znesek / - Miza;300 / - Stol;100 / - Klop;250", "650"], ["Postavka;Znesek / Miza;300 /  Stol;100 / Klop;250", "650"]] as const) assert.equal(vsota(z(t)), `Vsota: ${prav}`, t);
  });
  it("dodatno 2: ena sama skupina z vsoto na vrhu", () => {
    assert.equal(nejasne(z("Postavka;Znesek / Izlet v Rim;612,35 / Letalo;400,10 / Hotel;112,25 / Hrana;100,00")), "C2");
    assert.equal(nejasne(z("Kategorija;Postavka;Znesek / Stanovanje;;600 / ;Najem;500 / ;Elektrika;100")), "C2");
    assert.equal(vsota(z("Postavka;Znesek / Miza;9 / Stol;4 / Klop;5")), "Vsota: 18");
    assert.equal(nejasne(z("Postavka;Znesek / Dom;913,45 / Stroški;612,35 / Najem;500,10 / Elektrika;112,25 / Oprema;301,10 / Miza;301,10")), "C2 C3 C6");
    // znesek 0 ni vsota nicesar
    assert.equal(nejasne(z("Postavka;Znesek / Dom;77,00 / Najem;45,12 / Elektrika;31,88 / Darilo;0,00")), "C2");
  });
  it("[1] vec kot 15 vrstic: neznana vrstica med ponovljenimi oznakami je vidna, dvostolpcni proracun z okroglimi zneski vprasa", () => {
    const ure = Array.from({ length: 24 }, (_, i) => (i === 11 ? "Kontrola;3,10" : `${["Ana", "Bor", "Cene"][i % 3]};${7 + (i % 2)},${i + 10}`));
    assert.match(z(`Ime;Znesek / ${ure.join(" / ")}`), /^Oznake: Kontrola, Cene \(7x\), Ana \(8x\), Bor \(8x\)\.$/m);
    // vsota skupine NAD postavkami, vsi zneski na 50 EUR
    const proracun = "Postavka;Znesek / Stanovanje;900 / Najem;600 / Elektrika;100 / Voda;50 / Ogrevanje;150 / Hrana;550 / Trgovina;400 / Malica;50 / Pekarna;100 / Prevoz;300 / Gorivo;200 / Vinjeta;100 / Otroci;450 / Vrtec;350 / Krozki;100 / Zdravje;150 / Ocala;100 / Lekarna;50";
    assert.equal(nejasne(z(proracun)), "C2 C7 C11 C14 C17");
    // POD postavkami, ena skupina ima samo eno postavko
    assert.equal(nejasne(z("Postavka;Znesek / Ogrevanje;150,00 / Stanovanje;150,00 / Pekarna;400,00 / Restavracije;250,00 / Hrana;650,00 / Servis;50,00 / Vinjeta;450,00 / Parkirnina;600,00 / Prevoz;1.100,00 / Avto;100,00 / Dom;50,00 / Zivljenjsko;400,00 / Zavarovanja;550,00 / Fitnes;550,00 / Kino;450,00 / Prosti cas;1.000,00")), "C3 C6 C10 C14 C17");
    // clanarina: 20 za par, 10 za posameznika; razdeli se samo na pare enakih zneskov
    assert.equal(vsota(z(`Clan;Znesek / ${Array.from({ length: 18 }, (_, i) => `clan ${i};${i < 6 ? 20 : 10}`).join(" / ")}`)), "Vsota: 240");
    // dobropisi: ob razlicnih predznakih je taka razdelitev lahko nakljucna
    assert.equal(vsota(z(`Opis;Znesek / ${[4, 4, 2, 1, -5, 1, 1, 1, -2, 1, 9, 6, 3, 6, -3, 9].map((n, i) => `racun ${i};${n}`).join(" / ")}`)), "Vsota: 38");
  });
  it("skupine z enakima zadnjima postavkama; povprecje in najvec se preverita z vrstico Skupaj", () => {
    const t = "Postavka;Znesek / Stanovanje;1.180,40 / Najem;590,20 / Kredit;590,20 / Hrana;470,30 / Trgovina;310,10 / Malica;160,20 / Izleti;84,20 / Kino;42,10 / Kava;42,10";
    assert.equal(nejasne(z(t)), "C2 C5 C8");
    assert.equal(nejasne(z(t.split(" / ").slice(0, 1).concat(t.split(" / ").slice(1).reverse()).join(" / "))), "C4 C7 C10");
    // potrdi jo vrstica Skupaj, tudi pri okroglih zneskih
    const okrogla = "Postavka;Znesek / Stanovanje;600 / Najem;300 / Kredit;300 / Hrana;200 / Trgovina;100 / Malica;100 / Skupaj;800";
    assert.equal(nejasne(z(okrogla)), "A8 C2 C5");
    // vsota upostevanih vrstic (1600) ni enaka vrstici Skupaj: tudi povprecje in najvec imata opozorilo
    for (const racun of ["povprecje", "najvec", "najmanj"] as const) assert.match(z(okrogla, { racun, vsoteVrstice: [8], podatkiVrstice: [2, 5] }).split("\n")[0]!, /^NEUJEMANJE: vsota upostevanih vrstic 1\.600 ni enaka vrstici vsote v tabeli \(vrstica 8/, racun);
    assert.doesNotMatch(z(okrogla, { racun: "povprecje", vsoteVrstice: [2, 5, 8] }), /NEUJEMANJE/);
  });
  it("dodatno 3: prazna celica zunaj zdruzenega obmocja nima skupine", () => {
    const t = "Kategorija;Postavka;Znesek / Hrana;kruh;2,00 / ;mleko;1,00 / ;neznano;7,00 / Prevoz;bus;5,00 / ;taxi;12,00";
    const zdruzene: Array<[number, number, number]> = [[1, 2, 0], [4, 5, 0]];
    const s = z(t, { skupina: "Kategorija" }, { zdruzene });
    assert.match(s, /^- Prevoz: 17,00 \(2 vrstic\)\n- \(prazno\): 7,00 \(1 vrstic\)\n- Hrana: 3,00 \(2 vrstic\)$/m);
    assert.doesNotMatch(s, /DELNI/);
    assert.equal(vsota(z(t, { filter: [{ stolpec: "Kategorija", pogoj: "enako", vrednost: "Hrana" }] }, { zdruzene })), "Vsota: 3,00");
  });
  it("dodatno 4: velja branje 1.720, pri katerem se ujema vec vsot, tudi skupin", () => {
    const t = "Postavka;Znesek / Stanovanje;690 / Najem;405 / Ogrevanje;285 / Hrana;695 / Trgovina;235 / Restavracije;460 / Prevoz;335 / Parkirnina;250 / Gorivo;85 / Skupaj;1.720";
    assert.equal(nejasne(z(t)), "A11 C2 C5 C8");
    assert.match(z(t, { racun: "povprecje", vsoteVrstice: [2, 5, 8, 11] }), /^Povprecje: 286,67 /m);
  });
  it("[1] nic ni vec tiho: kratka tabela nasteje oznake vseh stetih vrstic, dolga robove, najvecje in drugacne", () => {
    const r = z("Postavka;Znesek / Miza;100,00 / Tečaj;1,08 / Stol;200,00 / Dostava;5,00");
    assert.match(r, /^Upostevane: Miza, Tečaj, Stol, Dostava \(vrstice 2-5\)\./m);
    assert.match(z("Postavka;Znesek / Miza;100,00 / Tečaj;1,08 / Stol;200,00 / Dostava;5,00", { vsoteVrstice: [3] }), /^Upostevane: Miza, Stol, Dostava \(vrstice 2, 4-5\)\./m);
    assert.match(z("Datum;Opis;Znesek / 1.3.2026;najem;10,00 / 2.3.2026;;20,50"), /^Upostevane: najem, 2\.3\.2026 \(vrstice 2-3\)\./m);
    assert.match(z("Postavka;Znesek / Miza;100,00 / Tečaj;1,08", { racun: "prestej", stolpec: undefined }), /^Upostevane: Miza, Tečaj \(vrstice 2-3\)\./m);
    const dolga = ["Datum;Opis;Opomba;Znesek", ...Array.from({ length: 30 }, (_, k) => `${k + 1}.3.2026;kupec ${k};${k % 3 ? "" : "nujno"};${100 + k * 3},10`)];
    dolga[12] = ";Kontrola;;111,11";
    dolga[20] = "19.3.2026;Vrh;;-9.999,00";
    const d = z(dolga.join(" / "));
    assert.doesNotMatch(d, /^Upostevane: /m);
    assert.match(d, /^Prva in zadnje tri upostevane vrstice: 2 »1\.3\.2026 \| kupec 0[^\n]*29 »28\.3\.2026 \| kupec 27[^\n]*31 »30\.3\.2026 \| kupec 29[^\n]*najvecji zneski: 21 »19\.3\.2026 \| Vrh [^\n]*31 »[^\n]*30 »/m);
    assert.match(d, /^Po obliki drugacne od vecine: 13 Kontrola, /m);
  });
  it("[3] vrstica Skupaj, ki je vsota samo dela vrstic in ne izida, je omenjena", () => {
    const t = "Opis;Znesek / a;10,00 / b;20,50 / Skupaj A;30,50 / c;5,00 / d;6,20 / Skupaj B;11,20 / Skupaj;41,70";
    assert.doesNotMatch(z(t, { vsoteVrstice: [4, 7] }), /ni enaka izidu|NEUJEMANJE/);
    // odgovor z zamikom za eno vrstico
    const r = z(t, { vsoteVrstice: [3, 6], podatkiVrstice: [4, 7] });
    assert.match(r, /^NAPAKA Nejasnih vrstic: 1 [^]*vrstica 8 »Skupaj \| 41,70«/);
    assert.match(z("I;Znesek / a;10 / Skupaj;10 / b;25 / c;7 / Skupaj;32"), /^Vsota: 42$[^]*Vrstica 6 »Skupaj \| 32« ni enaka izidu 42: je vsota samo dela vrstic/m);
  });
  it("[5] druga vrstica glave ni razlog za DELNI IZID; znesek z besedilom pod glavo ostane", () => {
    const r = z("Postavka;Cena;Cena;Kolicina / ;neto;bruto; / Hosting;809,69;987,82;29 / Tisk;120,00;146,40;1", { stolpec: "#3" });
    assert.match(r, /^Vsota: 1\.134,22$/m);
    assert.doesNotMatch(r, /DELNI/);
    assert.match(r, /Izpuscene glave in naslovi: 1 \(vrstica 2 /);
    // tudi pod ponovljeno glavo na drugi strani
    assert.equal(vsota(z("Postavka;Znesek / ;(v EUR) / a;10,00 / Postavka;Znesek / ;(v EUR) / b;5,50")), "Vsota: 15,50");
    for (const t of ["Postavka;Kol;Znesek / ;kos;EUR / a;1;10,00 / b;2;5,50", "Postavka;Znesek / ;(v EUR) / a;10,00 / b;5,50", "Postavka;Znesek / Opis;neto / a;10,00 / b;5,50"]) assert.doesNotMatch(z(t), /DELNI/, t);
    assert.match(z("Postavka;Znesek / Miza;po dogovoru / a;10,00 / b;5,50"), /^DELNI IZID: 1 celic[^\n]*po dogovoru/);
  });
  it("dodatno 7: filter brez sumnikov brez zadetka pove pravo vrednost", () => {
    const t = "Ime;Kraj;Znesek / Ana;Škofja Loka;10,00 / Bor;Kranj;20,00 / Cene;Škofja Loka;5,50";
    const f = (pogoj: "enako" | "vsebuje", vrednost: string) => ({ filter: [{ stolpec: "Kraj", pogoj, vrednost }] });
    const r = z(t, { racun: "prestej", stolpec: undefined, ...f("enako", "Skofja Loka") });
    assert.match(r, /^Stevilo vrstic: 0$/m);
    assert.match(r, /»Škofja Loka« \(2 vrstic\)/);
    assert.match(z(t, f("vsebuje", "skofja")), /^NAPAKA [^\n]*»Škofja Loka« \(2 vrstic\)/);
    assert.doesNotMatch(z(t, { racun: "prestej", stolpec: undefined, ...f("enako", "Celje") }), /Škofja|Kranj«/);
  });
});

/**
 * Lastnostni preizkus: nakljucne tabele s stalnim semenom. Resnica je sestevek celih centov, iz katerih je tabela izpisana; niti ene
 * vrednosti ali odlocitve ne vzame iz tabela-racun.ts. Velik generator (6000 tabel in vec): outputs/orodja/lina/tabele.
 */
describe("pregled 22. 12., cetrti krog: izpis vedno pokaze ali pove, da ni pokazal", () => {
  const z = (vrstice: string[][], dod: Partial<ZahtevaRacuna> = {}, t: Partial<TabelaRacuna> = {}) => racun({ vrstice, skrajsano: false, ...t }, { racun: "sestej", stolpec: "Znesek", ...dod });
  const cent = (i: number) => 100 + ((i * 7919) % 90_001);
  const pisi = (c: number) => `${Math.floor(c / 100)},${String(c % 100).padStart(2, "0")}`;
  /** Tocna vsota zneskov cent(0) ... cent(n - 1) brez izpuscenih, kot jo izpise modul. */
  const vsota = (n: number, brez: number[] = [], dodaj = 0) => {
    const c = Array.from({ length: n }, (_, i) => (brez.includes(i) ? 0 : cent(i))).reduce((a, b) => a + b, dodaj);
    return `Vsota: ${String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+$)/g, ".")},${String(c % 100).padStart(2, "0")}`;
  };
  const vrstica = (r: string, zacetek: string) => r.split("\n").find((v) => v.startsWith(zacetek)) ?? "";
  const POVZETEK = "Stete kot postavke, a po imenu so lahko povzetek: ";
  const oznake = (r: string) => vrstica(r, "Oznake: ").slice(8, -1).split(", ");
  const nenastetih = (r: string) => Number(/^Ni nastetih: (\d+) oznak[^\n]*filtriraj[^\n]*lastniku/m.exec(r)?.[1] ?? 0);
  /** n vrstic z razlicnimi oznakami; posebne: mesto -> cela vrstica. */
  const seznam = (n: number, oznaka: (i: number) => string, posebne: Record<number, string[]> = {}, glava = ["Opis", "Znesek"]) => [glava, ...Array.from({ length: n }, (_, i) => posebne[i] ?? [oznaka(i), pisi(cent(i))])];

  it("steta vrstica z imenom izracuna ob datumu je vedno navedena s stevilko, oznako in zneskom, a ne sprozi vprasanja", () => {
    const promet = (posebna: string[], dan: string[] = []) => [["Datum", ...dan.map(() => "Dan"), "Opis", "Znesek"], ...Array.from({ length: 80 }, (_, i) => (i === 40 ? posebna : [`${1 + (i % 28)}.3.2026`, ...dan, `kupec ${i}`, pisi(cent(i))]))];
    for (const ime of ["Število postavk", "Št. računov", "Count", "Povpr.", "Mediana", "Number of items", "Max", "Število vseh transakcij v marcu 2026"]) {
      const t = promet(["15.3.2026", ime, "80,00"]);
      const r = z(t);
      assert.equal(vrstica(r, "Vsota: "), vsota(80, [40], 8000), ime);
      assert.equal(vrstica(r, POVZETEK), `${POVZETEK}42 »${ime}« 80,00. Povej jih lastniku; ce katera ni postavka, ponovi z vsoteVrstice: [42].`);
      // odgovor lastnika velja: ni podatek ali je podatek; o potrjeni vrstici izid ne sprasuje vec
      for (const [odgovor, prav] of [[{ vsoteVrstice: [42] }, vsota(80, [40])], [{ podatkiVrstice: [42] }, vsota(80, [40], 8000)]] as Array<[Partial<ZahtevaRacuna>, string]>) {
        assert.equal(vrstica(z(t, odgovor), "Vsota: "), prav, ime);
        assert.equal(vrstica(z(t, odgovor), POVZETEK), "", ime);
      }
    }
    assert.match(vrstica(z(promet(["15.3.2026", "Max", "80,00"]), { racun: "prestej", stolpec: undefined }), POVZETEK), /povzetek: 42 »Max«\. /);
    // ob drugi oznaki namesto datuma ali poleg njega
    assert.match(vrstica(z(promet(["15.3.2026", "torek", "Število postavk", "80,00"], ["sreda"])), POVZETEK), /povzetek: 42 »torek Število postavk« 80,00\. /);
    // potrjena cela vrsta (nad 200 vrstic): odgovor za prvo velja za vse
    const popusti = seznam(300, (i) => `Popust ${i}`, Object.fromEntries(Array.from({ length: 60 }, (_, i) => [i * 5 + 1, [`kupec ${i}`, pisi(cent(i * 5 + 1))]])));
    assert.match(z(popusti), /^NAPAKA Nejasnih vrstic: 240 /);
    assert.equal(vrstica(z(popusti, { podatkiVrstice: [2] }), "Vsota: "), vsota(300));
    assert.equal(vrstica(z(popusti, { podatkiVrstice: [2] }), POVZETEK), "");
    // dva izida (prazne celice filtra): drugi steje vec vrstic in jih pokaze
    const dva = z([["Datum", "Vrsta", "Opis", "Znesek"], ["1.3.2026", "Pisarna", "Papir", "10,00"], ["2.3.2026", "", "Toner", "20,00"], ["3.3.2026", "", "Število postavk", "2,00"], ["4.3.2026", "Avto", "Gorivo", "30,00"]], { filter: [{ stolpec: "Vrsta", pogoj: "enako", vrednost: "Pisarna" }] });
    assert.match(dva, /^Vsota: 10,00\n[^]*^Upostevane: Pisarna Papir \(vrstice 2\)[^]*vrednost nad njimi:\nVsota: 32,00\n[^]*^Upostevane: Pisarna Papir, Toner, Število postavk \(vrstice 2-4\)[^]*povzetek: 4 »Število postavk« 2,00\. /m);
    assert.equal(dva.match(/^Glava: /gm)?.length, 1);
    // kratka tabela; navadna oznaka ni navedena
    assert.match(vrstica(z([["Datum", "Opis", "Znesek"], ["1.3.2026", "Plača", "1.500,00"], ["2.3.2026", "Popust trgovina", "-600,00"], ["3.3.2026", "Kava", "-0,10"]]), POVZETEK), /povzetek: 3 »Popust trgovina« -600,00\. /);
    assert.equal(vrstica(z(promet(["15.3.2026", "Pro Max", "80,00"])), POVZETEK), "");
    // veliko takih: prvih 15 in stevilo drugih
    const prenosi = vrstica(z([["Datum", "Opis", "Znesek"], ...Array.from({ length: 80 }, (_, i) => [`${1 + (i % 28)}.3.2026`, i % 4 === 1 ? "Prenos" : `kupec ${i}`, pisi(cent(i))])]), POVZETEK);
    assert.match(prenosi, new RegExp(`povzetek: 3 »Prenos« ${pisi(cent(1))}, 7 »Prenos« [^\n]*, 59 »Prenos« ${pisi(cent(57))} in se 5\\. [^\n]*vsoteVrstice: \\[3, 7, [\\d, ]*59\\]\\.$`));
  });

  it("dolga tabela nasteje oznake, dokler je prostora, najprej drugacne od drugih, in pove, koliko jih ni", () => {
    const tecaj = (k: number) => ({ [k]: ["Tečaj", "1,08"] });
    // prej je seznam nad 60 razlicnimi oznakami izginil brez besede
    const r61 = z(seznam(61, (i) => `artikel ${i}`, tecaj(30)));
    assert.deepEqual(oznake(r61), ["Tečaj", ...Array.from({ length: 61 }, (_, i) => `artikel ${i}`).filter((_, i) => i !== 30)]);
    assert.doesNotMatch(r61, /Ni nastetih/);
    for (const k of [100, 2500]) {
      const r = z(seznam(5000, (i) => `artikel ${i}`, tecaj(k)));
      assert.deepEqual(oznake(r).slice(0, 3), ["Tečaj", "artikel 0", "artikel 1"]);
      assert.ok(oznake(r).length > 200, String(oznake(r).length));
      assert.equal(oznake(r).length + nenastetih(r), 5000);
      assert.ok(r.indexOf("Ni nastetih") > r.indexOf("Vsota: ") && r.indexOf("Ni nastetih") < r.indexOf("Oznake: "));
    }
    // skupne besede z najmanj tremi crkami; oznake brez besed (sifre) so si podobne med seboj
    assert.equal(oznake(z(seznam(3000, (i) => `${["vijak", "kabel"][i % 2]} ${i} na 2 m`, { 1500: ["teža na 2 m", "7,30"] })))[0], "teža na 2 m");
    assert.equal(oznake(z(seznam(3000, (i) => `A${i}-7`, tecaj(1500))))[0], "Tečaj");
    assert.equal(oznake(z(seznam(3000, (i) => `vijak ${i}`, { 1500: ["77-B", "7,30"] })))[0], "77-B");
    // vsaka oznaka je sama svoja: najprej tista, ki se ne ponavlja
    const ime = (i: number) => String.fromCharCode(97 + (i % 26), 97 + (Math.floor(i / 26) % 26), 97 + (Math.floor(i / 676) % 26)).repeat(4);
    assert.equal(oznake(z(seznam(3000, (i) => ime(i % 1000), tecaj(1500))))[0], "Tečaj");
    // drugacna oblika (brez datuma) z obicajno besedo
    const brezDatuma = [["Datum", "Opis", "Znesek"], ...Array.from({ length: 3000 }, (_, i) => [i % 150 === 149 ? "" : `${1 + (i % 28)}.3.2026`, `artikel ${i}`, pisi(cent(i))])];
    assert.deepEqual(oznake(z(brezDatuma, { racun: "prestej", stolpec: undefined })).slice(0, 21), [...Array.from({ length: 20 }, (_, k) => `artikel ${k * 150 + 149}`), "artikel 0"]);
    // oznake, ki se razlikujejo sele za rezom, niso nastete in izid to pove; oznaka iz vec stolpcev pokaze vsakega
    const dolga = z(seznam(3000, (i) => (i % 3 ? `vijak ${i}` : `Nakup materiala po pogodbi z dne 1. 3. 2026 za objekt ${i}`)));
    assert.deepEqual(oznake(dolga).slice(0, 3), ["Nakup materiala po pogodbi z dne 1. 3. 2…", "vijak 1", "vijak 2"]);
    assert.equal(oznake(dolga).length + nenastetih(dolga), 3000);
    const stolpcev = (n: number) => oznake(z([[...Array.from({ length: n }, (_, k) => `S${k}`), "Opis", "Znesek"], ...Array.from({ length: 100 }, (_, i) => [...Array<string>(n).fill("Zavarovalnica in banka d.d., enota Ljubljana"), i === 50 ? "Tečaj" : `polica ${i}`, pisi(cent(i))])]));
    assert.ok(stolpcev(2).includes("Zavarovalnica… Zavarovalnica… Tečaj"), stolpcev(2)[0]);
    assert.ok(Math.max(...stolpcev(12).map((x) => x.length)) < 70);
    // dva izida: oznake so iz drugega, ki steje tudi vrstice s prazno celico filtra
    assert.equal(oznake(z([["Vrsta", "Opis", "Znesek"], ...Array.from({ length: 100 }, (_, i) => [i % 3 && i % 7 ? "" : `vrsta ${i}`, i === 1 ? "Tečaj" : `artikel ${i}`, pisi(cent(i))])], { filter: [{ stolpec: "Vrsta", pogoj: "vsebuje", vrednost: "vrsta" }] }))[0], "Tečaj");
    // brez oznak ali samo z datumi: ena beseda namesto tisoc zneskov
    assert.equal(vrstica(z([["Znesek"], ...Array.from({ length: 300 }, (_, i) => [pisi(cent(i))])]), "Oznake: "), "Oznake: (brez oznake) (300x).");
    assert.equal(vrstica(z([["Datum", "Znesek"], ...Array.from({ length: 300 }, (_, i) => [`${1 + (i % 28)}.${1 + (i % 12)}.2026`, pisi(cent(i))])]), "Oznake: "), "Oznake: (samo datum) (300x).");
  });

  it("izid je vedno pod mejo ovojnice: vsote, opozorila in stevilo nenastetih ostanejo pri najdaljsih oznakah in 20.000 vrsticah", () => {
    const N = 20_000;
    const dolg = (s: string, c = " zelo dolg opis postavke z veliko besedami") => (s + c.repeat(200)).slice(0, 200);
    const ovito = (r: string) => ovijPodatek("izracunaj_tabelo", `Izracun iz ${"x".repeat(255)}:\n${r}`).besedilo;
    const cel = (r: string, ...deli: RegExp[]) => {
      for (const d of [...deli, /^Obseg: /m]) assert.match(ovito(r), d);
    };
    // skrite vrstice, prerez, neberljive celice in napacna vrstica Skupaj: vsa opozorila hkrati
    const t = [["Datum", "Opis", "Kraj", "Znesek"], ...Array.from({ length: N }, (_, i) => [`${1 + (i % 28)}.3.2026`, dolg(`${i} artikel`), dolg(`${i % 700} kraj`), i % 5000 === 9 ? dolg(`po dogovoru ${i}`) : pisi(cent(i))])];
    t.push(["", dolg("Skupaj vse"), "", "1,00"], ["", "", "", ""], ["konec"]);
    cel(z(t, { vsoteVrstice: [N + 2] }, { skrajsano: true, zacetkiListov: [0], listi: [{ ime: dolg("List"), skrit: true }], skriteVrstice: [5, 6] }), /^NEUJEMANJE: /m, /DELNI IZID: tabela je prevelika[^\n]*4 celic ni upostevanih/, /^Delna vsota: \d/m, /2 vrstic, ki so v Excelu skrite/, /^Ni nastetih: \d+ oznak/m, /^Oznake: 0 artikel /m);
    // nevidni znaki se v ovojnici razsirijo v <U+200B>: seznam oznak in seznam skupin se zato skrajsata
    for (const [znaki, dod] of [["\u200b", {}], ["\u200b", { skupina: "Opis" }], ["[[", {}], ["<<<", {}]] as const) {
      const nevidne = [["Opis", "Znesek"], ...Array.from({ length: 2000 }, (_, i) => [`${i} ${znaki.repeat(60)}`, pisi(cent(i))])];
      const o = ovijPodatek("izracunaj_tabelo", (izracunajTabelo({ vrstice: nevidne, skrajsano: false }, { racun: "sestej", stolpec: "Znesek", ...dod }) as { rezultat: string }).rezultat);
      assert.doesNotMatch(o.besedilo, /\[odrezano\]/);
      assert.match(o.besedilo, /^Ni nastetih: \d+ oznak/m);
      const skupine = o.besedilo.split("\n").filter((x) => x.startsWith("- "));
      assert.equal(skupine.length > 0, "skupina" in dod);
      for (const s of skupine) assert.match(s, /: \d+,\d\d \(1 vrstic\)$/);
    }
    // 30 valut, najvecji zneski z dolgimi vrsticami in 30 neujemanj
    const VALUTE = "EUR USD GBP CHF HRK RSD BAM MKD PLN CZK HUF RON BGN SEK NOK DKK TRY JPY CNY CAD AUD SIT INR BRL MXN ZAR KRW THB SGD HKD".split(" ");
    const valute = [["Opis", "Znesek", "Valuta"], ...Array.from({ length: 3000 }, (_, i) => [dolg(`${i} artikel`), pisi(cent(i)), VALUTE[i % 30]!]), ...VALUTE.map((v, i) => [dolg("Skupaj vse"), `${i + 7},13`, v])];
    const v = z(valute, { racun: "najvec", vsoteVrstice: VALUTE.map((_, i) => 3002 + i) });
    for (const x of VALUTE) cel(v, new RegExp(`^Najvec ${x}: \\d+,\\d\\d `, "m"), new RegExp(`^NEUJEMANJE: vsota upostevanih vrstic [\\d.,]+ ${x} `, "m"));
    // dva izida (prazne celice skupine): oba cela, izpisane skupine imajo znesek, druge so prestete
    const dva = z([["Stranka", "Opis", "Znesek"], ...Array.from({ length: N }, (_, i) => [i % 3 && i % 7 ? "" : dolg(`${i} stranka`), dolg(`${i} artikel`), pisi(cent(i))])], { skupina: "Stranka" });
    cel(dva, /^DELNI IZID: \d+ vrstic ima prazen stolpec/m, /^Izid, ce za prazne celice velja vrednost nad njimi:\nVsota: [\d.,]+\nV stolpcu [^\n]*\n- /m);
    assert.equal(dva.match(/^Ni izpisanih: \d+ skupin\.$/gm)?.length, 2);
    for (const s of dva.split("\n").filter((x) => x.startsWith("- "))) assert.match(s, /: [\d.]+,\d\d \(\d+ vrstic\)$/);
    const dvaValut = z([["Stranka", "Opis", "Znesek", "Valuta"], ...Array.from({ length: 900 }, (_, i) => [i % 3 && i % 7 ? "" : dolg(`${i} stranka`), dolg(`${i} artikel`), pisi(cent(i)), VALUTE[i % 30]!])], { racun: "povprecje", skupina: "Stranka" });
    assert.equal(dvaValut.match(/^Povprecje [A-Z]{3}: [\d.]+,\d+(?: \(zaokrozeno na 2 decimalk\))?$/gm)?.length, 60);
    assert.deepEqual([dvaValut.match(/^Ni izpisanih: \d+ skupin\.$/gm)?.length, /^- /m.test(dvaValut)], [2, false]);
    // dolga nastevanja izpuscenih vrstic ne izrinejo vsot po skupinah
    const izpuscene: string[][] = [["Stranka", "Opis", "Znesek"]];
    const [niso, so]: number[][] = [[], []];
    for (let i = 0; izpuscene.length < N; i++) {
      izpuscene.push([`stranka ${i % 9}`, dolg(`${i} artikel`), pisi(cent(i))]);
      const st = izpuscene.length + 1;
      if (i % 40 === 9) izpuscene.push(["Stranka", "Opis", "Znesek"]);
      else if (i % 40 === 19) izpuscene.push([dolg("razdelek"), "", ""]);
      else if (i % 40 === 29) izpuscene.push(["stranka 1", dolg("siroka"), "1,00", "2,00"]);
      else if (i % 90 === 39 && niso.length < 200) izpuscene.push(["", dolg("Povprečje"), pisi(cent(i))]), niso.push(st);
      else if (i % 90 === 79 && so.length < 200) izpuscene.push(["stranka 2", dolg("Davek"), pisi(cent(i))]), so.push(st);
    }
    const s = z(izpuscene, { skupina: "Stranka", vsoteVrstice: niso, podatkiVrstice: so });
    cel(s, /^Izpuscene glave in naslovi: /m, /^Vrstice samo z besedilom, brez zneska: /m, /^Izpuscene vrstice, ki imajo vec polji kot glava: /m, /^Po odgovoru so podatki: /m);
    assert.equal(s.match(/^- stranka \d: [\d.]+,\d\d \(\d+ vrstic\)$/gm)?.length, 9);
    // vprasanje o 200 tabelah: vse stevilke so v njem
    const tabele = Array.from({ length: 200 }, (_, k) => [[dolg(`Naslov ${k}`), ""], ["Opis", "Znesek"], ...Array.from({ length: 5 }, (_, i) => [dolg(`${i} artikel`), pisi(cent(k * 5 + i))])]).flat();
    assert.match(ovito(z(tabele)), /^NAPAKA|Nejasnih vrstic: 200 [^]*vse stevilke: E \[1, 8, [\d, ]*1394\]/);
  });
});

describe("zaprt svet: nakljucne tabele proti neodvisni resnici", () => {
  const MESECI = ["januar", "februar", "marec", "april"];
  const kocka = (seme: number) => {
    let a = seme >>> 0;
    const f = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return { do: (n: number) => 1 + Math.floor(f() * n), ena: <T,>(x: readonly T[]) => x[Math.floor(f() * x.length)]!, p: (x: number) => f() < x };
  };
  const racun = (t: TabelaRacuna, z: ZahtevaRacuna) => {
    const r = izracunajTabelo(t, z);
    return r.ok ? r.rezultat : `NAPAKA ${r.napaka}`;
  };
  type Vrsta = { celice: string[]; podatek: boolean };
  const tabela = (seme: number) => {
    const k = kocka(seme);
    const sl = k.p(0.6);
    const izpis = (n: number) => {
      const [cel, dec] = (Math.abs(n) / 100).toFixed(2).split(".") as [string, string];
      const s = `${cel.replace(/\B(?=(\d{3})+$)/g, sl ? "." : ",")}${sl ? "," : "."}${dec}`;
      return n < 0 ? k.ena([`-${s}`, `(${s})`, `${s}-`]) : s;
    };
    const valute = k.ena([[""], ["EUR"], ["EUR", "USD"]] as const);
    const vCelici = k.p(0.5);
    const imena = k.p(0.2) ? ["Miza", "Total Energy d.o.o.", "Sum Up"] : ["Miza", "Stol", "Elektro 5", "Omara (bela)"];
    const vmes = k.ena(["", "", "", "Skupaj", "Skupaj", "Vmesna vsota:", " ", "Skupaj {m}", "{m} skupaj", "{m}", "Ukupno {m}", "Skupaj {m} z DDV"]);
    const konec = k.ena(["", "", "Skupaj", "Skupaj", "Total", " ", "Skupaj z DDV", "Za plačilo"]);
    const ime = k.ena(["Znesek", "Znesek", "2024"]);
    const nad = k.p(0.1);
    const red = k.ena([[0, 1, 2, 3], [2, 0, 3, 1], [3, 2, 1, 0]] as const);
    const ven: Vrsta[] = [];
    const daj = (oznaka: string, datum: string, n: number, valuta: string, podatek: boolean) => {
      const c = [oznaka.trim(), datum, vCelici && valuta ? `${izpis(n)} ${valuta}` : izpis(n), vCelici ? "" : valuta];
      ven.push({ celice: red.map((i) => c[i]!), podatek });
    };
    const glava = red.map((i) => ["Izdelek", "Datum", ime, "Valuta"][i]!);
    if (k.p(0.15)) ven.push({ celice: red.map((i) => (i ? "" : "Računi 2024")), podatek: false });
    ven.push({ celice: glava, podatek: false });
    const resnica = new Map<string, number>();
    let stevilo = 0;
    const vsota = (oznaka: string, x: Array<{ n: number; valuta: string }>, m: string) => {
      for (const v of new Set(x.map((y) => y.valuta))) {
        const n = x.filter((y) => y.valuta === v).reduce((a, y) => a + y.n, 0);
        daj(oznaka.replace("{m}", m), "", oznaka.includes("DDV") ? Math.round(n * 1.22) : n, v, false);
      }
    };
    const vse: Array<{ n: number; valuta: string }> = [];
    for (let g = 0; g < k.do(4); g++) {
      const skupina = Array.from({ length: k.do(4) }, () => ({ n: k.p(0.1) ? -k.do(500_000) : k.do(500_000), valuta: k.ena(valute) }));
      if (g && k.p(0.1)) ven.push({ celice: glava, podatek: false });
      if (vmes && nad) vsota(vmes, skupina, MESECI[g]!);
      for (const x of skupina) {
        daj(k.ena(imena), `${k.do(28)}. ${g + 1}. 2024`, x.n, x.valuta, true);
        resnica.set(x.valuta, (resnica.get(x.valuta) ?? 0) + x.n);
        stevilo++;
      }
      if (vmes && !nad) vsota(vmes, skupina, MESECI[g]!);
      if (k.p(0.2)) ven.push({ celice: ["", "", "", ""], podatek: false });
      vse.push(...skupina);
    }
    if (konec) vsota(konec, vse, "");
    return { ven, resnica, stevilo, stolpec: k.p(0.8) ? ime : `#${red.indexOf(2 as never) + 1}` };
  };
  const vsote = (r: string) => new Map([...r.matchAll(/^Vsota(?: (?!brez)(\S+))?: (-?[\d.]+,\d\d)$/gm)].map((m) => [m[1] ?? "", Math.round(Number(m[2]!.replaceAll(".", "").replace(",", ".")) * 100)]));
  it("500 tabel: nobenega napacnega zneska ali stevila brez vprasanja in po pravilnem odgovoru; nepopoln odgovor ne sesteva", () => {
    let brez = 0;
    let vprasanj = 0;
    for (let seme = 1; seme <= 500; seme++) {
      const t = tabela(seme + 640_000);
      const T: TabelaRacuna = { vrstice: t.ven.map((v) => v.celice), skrajsano: false };
      for (const racunR of ["sestej", "prestej"] as const) {
        const prav = (r: string) => !r.startsWith("DELNI") && (racunR === "prestej"
          ? new RegExp(`^Stevilo vrstic: ${t.stevilo}$`, "m").test(r)
          : JSON.stringify([...vsote(r)].sort()) === JSON.stringify([...t.resnica].sort()));
        let zah: ZahtevaRacuna = { racun: racunR, ...(racunR === "sestej" ? { stolpec: t.stolpec } : {}) };
        let r = racun(T, zah);
        for (let krog = 0; r.startsWith("NAPAKA"); krog++) {
          const v = vprasane(r);
          const opis = `seme ${seme} ${racunR}\n${T.vrstice.map((x, i) => `${i + 1} ${x.join(";")}`).join("\n")}\n${r}`;
          assert.ok(v.length && krog < 5, opis);
          vprasanj++;
          const odg = (x: typeof v): ZahtevaRacuna => {
            const je = (y: (typeof v)[number]) => y.vrsta === "E" || t.ven[y.st - 1]!.podatek;
            const dodaj = (prej: number[] | undefined, y: typeof v) => [...(prej ?? []), ...y.map((w) => w.st)];
            return { ...zah, vsoteVrstice: dodaj(zah.vsoteVrstice, x.filter((y) => !je(y))), podatkiVrstice: dodaj(zah.podatkiVrstice, x.filter(je)) };
          };
          // nepopoln (tudi prazen) odgovor: novo vprasanje; izracuna samo, ce je izpuscena vrstica medtem dokazana vsota
          for (const del of [v.slice(0, -1), v.filter((_, i) => i % 2)]) {
            const delen = racun(T, odg(del));
            if (!delen.startsWith("NAPAKA")) assert.ok(prav(delen), `NEPOPOLN ODGOVOR ${opis}\n${delen}`);
          }
          zah = odg(v);
          r = racun(T, zah);
        }
        if (!zah.vsoteVrstice) brez++;
        const opis = `seme ${seme} ${racunR}\n${T.vrstice.map((x, i) => `${i + 1} ${x.join(";")}`).join("\n")}\n${r}`;
        assert.ok(prav(r), `NAROBE (prav ${racunR === "prestej" ? t.stevilo : JSON.stringify([...t.resnica])}) ${opis}`);
      }
    }
    // generator mora zares preizkusiti obe poti
    assert.ok(brez > 150 && vprasanj > 500, `${brez} brez vprasanja, ${vprasanj} vprasanj`);
  });
  it("ciste tabele majhnih kolicin: vprasa natanko takrat, ko je vrstica enaka vsoti vseh vsaj dveh nad njo", () => {
    let vprasanj = 0;
    for (let seme = 1; seme <= 1000; seme++) {
      const k = kocka(seme + 99_000);
      const x = Array.from({ length: 3 + (seme % 28) }, () => k.do(10));
      const enaka = x.some((n, i) => i > 1 && x.slice(0, i).reduce((a, b) => a + b, 0) === n);
      const r = racun(csv(["I;Z", ...x.map((n, i) => `art ${i};${n}`)].join("\n")), { racun: "sestej", stolpec: "Z" });
      assert.equal(r.startsWith("NAPAKA"), enaka, `seme ${seme}: ${x.join(" ")}`);
      if (enaka) vprasanj++;
      else assert.match(r, new RegExp(`^Vsota: ${x.reduce((a, b) => a + b, 0)}$`, "m"));
    }
    assert.ok(vprasanj > 20 && vprasanj < 90, String(vprasanj));
  });
});

describe("orodje izracunaj_tabelo", () => {
  const okolje = async () => {
    const root = await mkdtemp(path.join(tmpdir(), "lina-racun-"));
    await mkdir(path.join(root, MAPA_PREJETIH_DATOTEK), { recursive: true });
    const o = orodjaLine(root).find((x) => x.definicija.ime === "izracunaj_tabelo")!;
    return async (ime: string, b: Uint8Array | string, a: Record<string, unknown>) => {
      const pot = path.join(root, MAPA_PREJETIH_DATOTEK, ime);
      await writeFile(pot, b);
      const r = (await o.izvedi({ pot, ...a }, { nalogaId: "o-0000000000000001", klicId: "k1", signal: new AbortController().signal } as never)) as { ok: boolean; rezultat?: string; napaka?: string };
      assert.deepEqual(ovijPodatek("izracunaj_tabelo", (r.rezultat ?? r.napaka)!).vbrizg, []);
      return r.ok ? r.rezultat! : `NAPAKA ${r.napaka}`;
    };
  };
  const list = (vrstice: string) => `<worksheet><sheetData>${vrstice}</sheetData></worksheet>`;
  const b = (r: string, t: string) => `<c r="${r}" t="inlineStr"><is><t>${t}</t></is></c>`;
  /** Cel paket XLSX (workbook.xml in povezave): listi so datoteke sheetN; zavihki [ime, r:id, state] dolocajo vrstni red. */
  const paket = (listi: string[], zavihki = listi.map((_, i) => [`List${i + 1}`, `rId${i + 1}`, ""])) => [
    { pot: "_rels/.rels", vsebina: '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { pot: "xl/workbook.xml", vsebina: `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${zavihki.map(([ime, id, stanje], i) => `<sheet name="${ime}" sheetId="${i + 1}" r:id="${id}"${stanje ? ` state="${stanje}"` : ""}/>`).join("")}</sheets></workbook>` },
    { pot: "xl/_rels/workbook.xml.rels", vsebina: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${listi.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` },
    ...listi.map((vsebina, i) => ({ pot: `xl/worksheets/sheet${i + 1}.xml`, vsebina })),
  ];
  it("CSV z diska; izid ne sprozi zaznave vbrizga; branje brez potrditve, zaseben izid", async () => {
    const f = await okolje();
    const r = await f("racuni.csv", "Dobavitelj;Znesek\nPapirnica;1.234,56\nElektro;99,90\n", { racun: "sestej", stolpec: "Znesek" });
    assert.match(r, /Vsota: 1\.334,46$/m);
    assert.deepEqual(ovijPodatek("izracunaj_tabelo", r).vbrizg, []);
    const o = orodjaLine().find((x) => x.definicija.ime === "izracunaj_tabelo")!;
    assert.deepEqual([o.razred, o.zasebniIzid, o.zaupenIzid], ["branje", true, undefined]);
    assert.match(await f("x.txt", "a", { racun: "prestej" }), /^NAPAKA .*tabel/i);
  });
  it("XLSX: stevilka 1.234 je decimalna, besedilo 1.234 pa dvoumno; oblika valute se pove", async () => {
    const f = await okolje();
    const st = (v: string) => ustvariZip(paket([list(`<row r="1">${b("A1", "Znesek")}</row>${v}`)]));
    const r = await f("a.xlsx", st('<row r="2"><c r="A2"><v>1.234</v></c></row><row r="3"><c r="A3"><v>0.1</v></c></row><row r="4"><c r="A4"><v>0.2</v></c></row>'), { racun: "sestej", stolpec: "Znesek" });
    assert.match(r, /Vsota: 1,534$/m);
    assert.match(r, /valut[^\n]*Excel/i);
    assert.match(await f("b.xlsx", st(`<row r="2">${b("A2", "1.234")}</row><row r="3"><c r="A3"><v>0.1</v></c></row>`), { racun: "sestej", stolpec: "Znesek" }), /^NAPAKA .*dvoumn/i);
    // stevilka iz Excela ostane decimalna tudi, ko besedilne celice kazejo slovenski zapis
    assert.match(await f("c.xlsx", st(`<row r="2">${b("A2", "5,50")}</row><row r="3"><c r="A3"><v>1.234</v></c></row>`), { racun: "sestej", stolpec: "Znesek" }), /Vsota: 6,734$/m);
  });
  it("XLSX z vec listi: listov ne sesteje skupaj, zahteva izbiro", async () => {
    const f = await okolje();
    const l = (v: string) => list(`<row r="1">${b("A1", "Znesek")}</row><row r="2"><c r="A2"><v>${v}</v></c></row>`);
    const x = ustvariZip(paket([l("10"), l("7")]));
    assert.match(await f("a.xlsx", x, { racun: "sestej", stolpec: "Znesek" }), /^NAPAKA .*2 list/);
    assert.match(await f("a.xlsx", x, { racun: "sestej", stolpec: "Znesek", list: 2 }), /Vsota: 7$/m);
  });
  it("skrita vrstica Excela je v vsoti in izid to pove (pregled 2 bralnika [5])", async () => {
    const f = await okolje();
    const x = ustvariZip(paket([list(`<row r="1">${b("A1", "Znesek")}</row><row r="2"><c r="A2"><v>10</v></c></row><row r="3" hidden="1"><c r="A3"><v>5</v></c></row>`)]));
    const r = await f("h.xlsx", x, { racun: "sestej", stolpec: "Znesek" });
    assert.match(r, /^Vsota: 15$/m);
    assert.match(r, /1 vrstic, ki so v Excelu skrite/);
  });
  it("NEUJEMANJE z vrstico Skupaj ostane nad naslovom izida orodja", async () => {
    const f = await okolje();
    const r = await f("n.csv", "I;Z\na;10\nb;20\nSkupaj;31\n", { racun: "sestej", stolpec: "Z", vsoteVrstice: [4] });
    assert.match(r.split("\n")[0]!, /^NEUJEMANJE:/);
    assert.match(r.split("\n")[1]!, /^Izracun iz n\.csv:/);
  });
  it("odgovor iz vprasanja gre skozi zaprto shemo orodja: vsoteVrstice in podatkiVrstice, tudi 199 stevilk; prazen seznam ni odgovor", async () => {
    const f = await okolje();
    const shema = orodjaLine().find((x) => x.definicija.ime === "izracunaj_tabelo")!.definicija.parametri;
    const zahteva = { racun: "sestej", stolpec: "Z" };
    const vsebina = "I;Z\na;1\nb;2\nc;3\nSkupaj januar;6\n";
    const v = await f("o.csv", vsebina, zahteva);
    assert.equal(nejasne(v), "A5 C4");
    assert.equal(await f("o.csv", vsebina, { ...zahteva, vsoteVrstice: [], podatkiVrstice: [] }), v);
    const odgovor = { ...zahteva, vsoteVrstice: [5], podatkiVrstice: [4] };
    assert.equal(preveriArgumente(shema, { pot: "o.csv", ...odgovor }), null);
    assert.match(await f("o.csv", vsebina, odgovor), /^Vsota: 6$/m);
    // vse so podatki razen vrstice 8
    const davek = `I;Z\n${Array.from({ length: 200 }, (_, i) => `Placilo DDV ${i + 1};${100 + i},00`).join("\n")}\n`;
    const vse = vprasane(await f("d.csv", davek, zahteva)).map((x) => x.st);
    assert.equal(vse.length, 200);
    const razen = { ...zahteva, vsoteVrstice: [8], podatkiVrstice: vse.filter((x) => x !== 8) };
    assert.equal(preveriArgumente(shema, { pot: "d.csv", ...razen }), null);
    assert.match(await f("d.csv", davek, razen), /^Vsota: 39\.794,00$/m);
  });
  it("prava datoteka XLSX iz LibreOffice: Excelove stevilke vrstic in zdruzene celice od bralnika do zneska", async (t) => {
    // vrstica 1 naslov, 2 prazna, 3 glava, 4-5 Hrana (zdruzeno), 6 brez kategorije, 7-8 Prevoz (zdruzeno), 9 DDV
    const bajti = Buffer.from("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", "base64");
    const { MEJE_LASTNIKA, surovIzvlecek } = await import("./dokument-izvlecek.server.ts");
    if (!("stevilkeVrstic" in (await surovIzvlecek("s.xlsx", bajti, MEJE_LASTNIKA)))) return t.skip("bralnik iz lina-0264-rb se ni zdruzen: surovIzvlecek ne vrne stevilkeVrstic in zdruzene");
    const f = await okolje();
    const zahteva = { racun: "sestej", stolpec: "Znesek" };
    const v = await f("s.xlsx", bajti, zahteva);
    assert.equal(nejasne(v), "A9");
    assert.doesNotMatch(v, /praznih vrstic Excela/);
    assert.match(await f("s.xlsx", bajti, { ...zahteva, vsoteVrstice: [9] }), /^Vsota: 27$[^]*^Upostevane: Hrana kruh, mleko, neznano, Prevoz bus, taxi \(vrstice 4-8\)\./m);
    assert.match(await f("s.xlsx", bajti, { ...zahteva, vsoteVrstice: [9], skupina: "Kategorija" }), /^- Prevoz: 17 \(2 vrstic\)\n- \(prazno\): 7 \(1 vrstic\)\n- Hrana: 3 \(2 vrstic\)$/m);
    assert.match(await f("s.xlsx", bajti, { ...zahteva, vsoteVrstice: [9], filter: [{ stolpec: "Kategorija", pogoj: "enako", vrednost: "Hrana" }] }), /^Vsota: 3$/m);
  });
  it("neveljavni argumenti se ustavijo pri shemi orodja, pred modulom", () => {
    const shema = orodjaLine().find((x) => x.definicija.ime === "izracunaj_tabelo")!.definicija.parametri;
    const dobro = { pot: "o.csv", racun: "sestej", stolpec: "Znesek", filter: [{ stolpec: "Opis", pogoj: "enako", vrednost: "a" }] };
    assert.equal(preveriArgumente(shema, dobro), null);
    const pogoj = (dod: Record<string, unknown>) => ({ filter: [{ ...dobro.filter[0], ...dod }] });
    for (const [slabo, napaka] of [
      [{ racun: "foo" }, "racun: vrednost ni dovoljena"], [{ racun: null }, "racun: vrednost ni dovoljena"], [{ racun: undefined }, "racun: vrednost ni dovoljena"],
      [{ stolpec: 3 }, "stolpec: pricakovan niz"], [{ stolpec: null }, "stolpec: pricakovan niz"], [{ skupina: 3 }, "skupina: pricakovan niz"],
      [{ filter: "Opis = a" }, "filter: pricakovan seznam"], [{ filter: null }, "filter: pricakovan seznam"], [{ filter: {} }, "filter: pricakovan seznam"], [{ filter: ["a"] }, "filter[0]: pricakovan objekt"], [{ filter: [null] }, "filter[0]: pricakovan objekt"],
      [pogoj({ stolpec: 2 }), "filter[0].stolpec: pricakovan niz"], [pogoj({ pogoj: "foo" }), "filter[0].pogoj: vrednost ni dovoljena"], [pogoj({ vrednost: 5 }), "filter[0].vrednost: pricakovan niz"], [{ filter: [{ stolpec: "Opis", pogoj: "enako" }] }, "filter[0].vrednost: manjka"],
      [{ zapis: "de" }, "zapis: vrednost ni dovoljena"], [{ list: "1" }, "list: pricakovano stevilo"], [{ list: 0 }, "list: premajhno"], [{ zVsotami: "da" }, "zVsotami: pricakovan da/ne"],
      [{ vsoteVrstice: "41" }, "vsoteVrstice: pricakovan seznam"], [{ vsoteVrstice: ["41"] }, "vsoteVrstice[0]: pricakovano stevilo"], [{ podatkiVrstice: [1.5] }, "podatkiVrstice[0]: pricakovano stevilo"], [{ izpusti: [41] }, "izpusti: neznan argument"],
    ] as Array<[Record<string, unknown>, string]>) assert.equal(preveriArgumente(shema, { ...dobro, ...slabo }), `argumenti.${napaka}`, JSON.stringify(slabo));
    const { racun: _racun, ...brezRacuna } = dobro;
    assert.equal(preveriArgumente(shema, brezRacuna), "argumenti.racun: manjka");
  });
  it("izid orodja z dolgimi oznakami in dolgim imenom datoteke gre cel skozi ovojnico", async () => {
    const f = await okolje();
    const dolga = `Datum;Opis;Znesek\n${Array.from({ length: 3000 }, (_, i) => `${1 + (i % 28)}.3.2026;${i === 900 ? "Tečaj" : `${i} dolg opis postavke, ki ga izid skrajsa na zacetek`};${1 + ((i * 7919) % 9001)},50`).join("\n")}\n;Skupaj;1,00\n`;
    const r = await f(`${"x".repeat(251)}.csv`, dolga, { racun: "sestej", stolpec: "Znesek", vsoteVrstice: [3002] });
    const o = ovijPodatek("izracunaj_tabelo", r).besedilo;
    assert.doesNotMatch(o, /\[odrezano\]/);
    assert.match(o, /^NEUJEMANJE: [^]*^Izracun iz x+\.csv:$[^]*^Vsota: [\d.]+,\d\d$[^]*^Obseg: celotna tabela\.$[^]*^Ni nastetih: \d+ oznak[^]*^Oznake: Tečaj, /m);
  });
  it("prevelika tabela da oznacen DELNI izid v prvi vrstici izida orodja", async () => {
    const f = await okolje();
    const r = await f("v.csv", `A;Znesek\n${"a;1\n".repeat(700_000)}`, { racun: "sestej", stolpec: "Znesek" });
    assert.match(r.split("\n")[0]!, /^DELNI IZID: tabela je prevelika/);
    assert.match(r.split("\n")[1]!, /^Izracun iz v\.csv:/);
  });
  it("T6: celo stevilo z vec kot 15 mesti iz XLSX ostane natancno", async () => {
    const f = await okolje();
    const x = ustvariZip(paket([list(`<row r="1">${b("A1", "Znesek")}</row><row r="2"><c r="A2"><v>12345678901234567</v></c></row><row r="3"><c r="A3"><v>1</v></c></row>`)]));
    assert.match(await f("t6.xlsx", x, { racun: "sestej", stolpec: "Znesek" }), /^Vsota: 12\.345\.678\.901\.234\.568$/m);
  });
  it("T3: listi po vrstnem redu zavihkov in imenih iz workbook.xml; skrit list je oznacen; ime lista je v izidu", async () => {
    const f = await okolje();
    const l = (v: string) => list(`<row r="1">${b("A1", "Znesek")}</row><row r="2"><c r="A2"><v>${v}</v></c></row>`);
    // datoteka sheet1 je drugi zavihek
    const x = ustvariZip(paket([l("10"), l("7")], [["Februar", "rId2", ""], ["Januar", "rId1", "hidden"]]));
    const n = await f("a.xlsx", x, { racun: "sestej", stolpec: "Znesek" });
    assert.match(n, /^NAPAKA .*1 »Februar«.*2 »Januar« \(skrit list\)/);
    const r = await f("a.xlsx", x, { racun: "sestej", stolpec: "Znesek", list: 1 });
    assert.match(r, /^List: 1 »Februar«$/m);
    assert.match(r, /^Vsota: 7$/m);
    assert.match(await f("a.xlsx", x, { racun: "sestej", stolpec: "Znesek", list: 2 }), /^List: 2 »Januar« \(skrit list\)$[^]*^Vsota: 10$/m);
  });
  it("izracun uvazata samo orodje lastnika in priponka v njegovem pogovoru (znanje za klice ostane brez cen)", async () => {
    const tu = path.dirname(fileURLToPath(import.meta.url));
    const uvozniki = async (modul: string): Promise<string[]> => {
      const uvoz: string[] = [];
      for (const d of await readdir(tu)) if (/\.tsx?$/.test(d) && !/\.test\.ts$/.test(d) && (await readFile(path.join(tu, d), "utf8")).includes(`"./${modul}"`)) uvoz.push(d);
      return uvoz.sort();
    };
    assert.deepEqual(await uvozniki("tabela-racun.ts"), ["orkestrator-orodja.server.ts", "vsote-priponk.server.ts"]);
    assert.deepEqual(await uvozniki("vsote-priponk.server.ts"), ["asistent-pogovor.server.ts"]);
  });
});
