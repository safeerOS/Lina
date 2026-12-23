/**
 * Kar je pokazalo merilo 20 lastnikovih nalog (22. 12. 2026): naročilo za Lininim predlogom »zaženi enkrat: …«, pogovorne vprašalnice, primer novega
 * imena, »vsak dan štej od 01« in pregled diska. Lastnik: »ni potrebno posebej dovoljenje«, kadar naročilo dejanje pričakuje.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { dovoljenaSkripta, dovoljenPremik, dovoljenZapis, jeDeloZDatotekami, krajiNarocila, narociloNaloge, obicajniPrenos, pricakujeOrodje } from "./dovoljenje-iz-narocila.server.ts";
import { omenjaPonavljanje, razumiPonavljanje } from "./ponavljanje.ts";

const dom = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-merilo-")));
after(() => rmSync(dom, { recursive: true, force: true }));
for (const m of ["Dokumenti", "Slike/izlet", "Prejeto", "Lina-naloge/n1"]) mkdirSync(path.join(dom, m), { recursive: true });
for (const f of ["Dokumenti/ponudba.docx", "Dokumenti/cenik.csv", "Slike/izlet/IMG_01.jpg", "Slike/izlet/2026-08-15-01.jpg", "Slike/izlet/naslovna.jpg"]) writeFileSync(path.join(dom, f), "x\n");
const v = (p: string) => path.join(dom, p);
const o = { dovoljene: ["Dokumenti", "Slike", "Prejeto"].map(v), dom };
const naroceno = (...besede: string[]) => krajiNarocila(besede, o);
const preimenuje = (n: string) => dovoljenPremik(naroceno(n), v("Slike/izlet/IMG_01.jpg"), v("Slike/izlet/2026-08-14-01.jpg"));
const skripta = (...n: string[]) => dovoljenaSkripta(naroceno(...n), { pot: v("Lina-naloge/n1/s.py"), spreminja: [v("Slike/izlet")], ustvarja: [] }, true);
const PREIMENUJ = "v ~/Slike/izlet preimenuj slike po datumu, takole 2026-08-14-01.jpg, vsak dan stej od 01 naprej";

describe("naročilo za predpono za zagon", () => {
  for (const p of ["zaženi enkrat: ", "Zazeni nalogo: ", "nova naloga: ", "run once: "]) {
    it(`»${p}« je samo predpona`, () => {
      assert.equal(preimenuje(`${p}${PREIMENUJ}`), true);
      assert.equal(dovoljenZapis(naroceno(`${p}popravi ~/Dokumenti/cenik.csv`), v("Dokumenti/cenik.csv"), [], true), true);
      assert.equal(dovoljenZapis(naroceno(`${p}preglej ~/Dokumenti/cenik.csv`), v("Dokumenti/cenik.csv")), false);
    });
  }
  it("predpona ne naroči zagona skripte", () => {
    const n = "napiši skripto, ki preimenuje slike v ~/Slike/izlet";
    assert.deepEqual([skripta(`zaženi nalogo: ${n}`), skripta(`zaženi enkrat: ${n}`), skripta(`zaženi nalogo: ${n}, in jo poženi`)], [false, false, true]);
  });
});

describe("primer novega imena ni izjema", () => {
  for (const n of [
    PREIMENUJ, "preimenuj slike v ~/Slike/izlet po datumu, takole: 2026-08-14-01.jpg", "preimenuj slike v ~/Slike/izlet po datumu, npr. 2026-08-14-01.jpg",
    "preimenuj slike v ~/Slike/izlet po datumu, na primer 2026-08-14-01.jpg", "preimenuj slike v ~/Slike/izlet po datumu v obliki 2026-08-14-01.jpg",
    "rename the photos in ~/Slike/izlet by date, for example 2026-08-14-01.jpg", "rename the photos in ~/Slike/izlet by date, like this 2026-08-14-01.jpg",
  ]) it(`da: ${n}`, () => assert.equal(preimenuje(n), true));
  for (const n of [
    "preimenuj slike v ~/Slike/izlet po datumu, npr. naslovna.jpg pusti", "preimenuj slike v ~/Slike/izlet po datumu, na primer naslovna.jpg ne",
    "preimenuj slike v ~/Slike/izlet po datumu, 2026-08-14-01.jpg pusti", "preimenuj slike v ~/Slike/izlet po datumu, naslovna.jpg pusti",
    "preimenuj slike v ~/Slike/izlet po datumu, takole naslovne.jpg ne diraj",
  ]) it(`vpraša: ${n}`, () => assert.equal(preimenuje(n), false));
});

describe("spreminjanje slik je sprememba datotek", () => {
  for (const n of ["pomanjšaj slike v ~/Slike/izlet", "napiši skripto, ki vse slike v ~/Slike/izlet pomanjša na pol, in jo poženi", "obreži slike v ~/Slike/izlet na kvadrat", "resize the photos in ~/Slike/izlet to 1920 px", "napisi skripto ki vse slike v ~/Slike/izlet pomanjsa na pol in jo pozeni"])
    it(`da: ${n}`, () => assert.equal(skripta(n), true));
  for (const n of ["napiši skripto, ki slike v ~/Slike/izlet pomanjša na pol", "zakaj so slike v ~/Slike/izlet pomanjšane?", "Ana je pomanjšala slike v ~/Slike/izlet"]) it(`vpraša: ${n}`, () => assert.equal(skripta(n), false));
});

describe("prenos s strani v povedano mapo", () => {
  const sme = (n: string, p = "Prejeto/racun-november.pdf") => dovoljenZapis(naroceno(n), v(p));
  for (const n of [
    "s te strani shrani racun za november v Prejeto", "shrani račun za november s te strani v mapo Prejeto", "prenesi račun s strani v ~/Prejeto", "s spletne strani shrani račun v ~/Prejeto",
    "z interneta prenesi cenik v ~/Prejeto", "from this page download the November invoice to ~/Prejeto", "download the invoice from the website to ~/Prejeto",
  ]) it(`da: ${n}`, () => assert.deepEqual([sme(n), sme(n, "Dokumenti/racun-november.pdf"), sme(n, "Prejeto/racun.desktop")], [true, false, false]));
  it("»iz strani ~/x.html« je datoteka na disku: vir, ki se ne spremeni", () => {
    const n = naroceno("posodobi iz strani ~/Dokumenti/stran.html tabelo v ~/Prejeto/cene.csv");
    assert.deepEqual([dovoljenZapis(n, v("Dokumenti/stran.html")), dovoljenZapis(n, v("Prejeto/cene.csv"))], [false, true]);
  });
  it("brez vprašanja samo dokument, slika ali posnetek; program, skrita datoteka in zavajajoče ime vprašajo", () => {
    for (const f of ["racun-november.pdf", "Račun št. 7.PDF", "cenik.xlsx", "slika.jpeg", "»letno« [2026] poročilo.docx"]) assert.equal(obicajniPrenos(v(`Prejeto/${f}`)), true, f);
    for (const f of ["racun.exe", "racun.pdf.exe", "namesti.sh", "paket.deb", "racun.desktop", "stran.html", "slika.svg", "racun", ".racun.pdf", "račun\u202efdp.exe", "račun\u202egnp.pdf", "racun\n.pdf"]) assert.equal(obicajniPrenos(v(`Prejeto/${f}`)), false, JSON.stringify(f));
  });
  for (const n of ["preberi mi s strani, kdaj je odvoz, in glej v ~/Prejeto", "s te strani je Ana shranila račun v ~/Prejeto", "s strani shrani račun v ~/Prejeto, a me prej vprašaj", "prenesi račun s strani"]) it(`vpraša: ${n}`, () => assert.equal(sme(n), false));
});

describe("kratek angleški ukaz s samimi potmi", () => {
  const [IZ, V] = [v("Dokumenti/ponudba.docx"), v("Prejeto/ponudba.docx")];
  for (const n of ["move ~/Dokumenti/ponudba.docx to ~/Prejeto", "move ~/Dokumenti/ponudba.docx into ~/Prejeto", "relocate ~/Dokumenti/ponudba.docx to ~/Prejeto", "Move ~/Dokumenti/ponudba.docx to ~/Prejeto, please"])
    it(`da: ${n}`, () => assert.deepEqual([dovoljenPremik(naroceno(n), IZ, V), dovoljenPremik(naroceno(n), v("Dokumenti/cenik.csv"), v("Prejeto/cenik.csv"))], [true, false]));
  it("rename v isti mapi", () => {
    const n = naroceno("rename ~/Dokumenti/ponudba.docx to ~/Dokumenti/ponudba-2.docx");
    assert.deepEqual([dovoljenPremik(n, IZ, v("Dokumenti/ponudba-2.docx")), dovoljenPremik(n, IZ, V)], [true, false]);
  });
  for (const n of ["don't move ~/Dokumenti/ponudba.docx to ~/Prejeto", "Ana will move ~/Dokumenti/ponudba.docx to ~/Prejeto", "move ~/Dokumenti/ponudba.docx to ~/Slike", "how to move ~/Dokumenti/ponudba.docx to ~/Prejeto"])
    it(`vpraša: ${n}`, () => assert.equal(dovoljenPremik(naroceno(n), IZ, V), false));
});

describe("pogovorno vprašanje o datoteki je delo", () => {
  for (const n of ["kolk znese ponudba ~/Dokumenti/ponudba.docx z ddv in do kdaj velja. na kratko", "kolko je skupaj v ~/Dokumenti/cenik.csv", "kva piše v ~/Dokumenti/ponudba.docx", "kera slika je največja v ~/Slike/izlet", "kok velika je mapa ~/Slike/izlet", "kok datotek je v mapi Slike", "kok slik imam v ~/Slike/izlet", "kok velikih slik je v ~/Slike/izlet",
    "v ~/Slike ničesar ne spreminjaj, samo povej, koliko slik je v njej", "ničesar ne spreminjaj v ~/Slike, samo preglej"])
    it(n, () => assert.equal(jeDeloZDatotekami(n, o), true));
  for (const n of ["kolk je ura", "kva delaš", "kok si", "kok se odpre mapa ~/Slike/izlet", "kok naj uredim ~/Slike/izlet", "kok prenesem slike v ~/Slike/izlet", "v ~/Slike ničesar ne spreminjaj", "ne odpiraj ~/Slike, samo povej, kaj misliš"]) it(`pogovor: ${n}`, () => assert.equal(jeDeloZDatotekami(n, o), false));
});

describe("»vsak dan« ob štetju deli stvari, ni urnik", () => {
  for (const n of [
    PREIMENUJ, "preimenuj slike v ~/Slike/izlet po datumu, vsak dan štej od 01 naprej", "preimenuj slike po datumu, vsak dan začni znova z 01", "preimenuj slike po datumu, vsak dan oštevilči od 1 naprej.",
    "preimenuj slike po datumu, za vsak dan začni pri 1", "oštevilči račune, vsak mesec začni od 1", "rename the photos by date, count each day from 01", "rename the photos by date, start every day from 01",
  ]) it(`enkrat: ${n}`, () => { assert.equal(razumiPonavljanje(n).izid, "ni"); assert.equal(omenjaPonavljanje(n), false); });
  for (const n of ["kva pišeš vsak dan ob 7h", "kera opravila delaš vsak ponedeljek", "zakej piše dnevnik vsak dan ob 7h"]) it(`pogovorno vprašanje ni naročilo rutine: ${n}`, () => assert.equal(razumiPonavljanje(n).izid, "ni"));
  for (const [n, izid] of [
    ["v ~/Slike/izlet preimenuj slike po datumu, vsak dan ob 8h", "urnik"], ["vsak dan štej korake", "urnik"], ["vsak dan štej nove datoteke v ~/Prejeto in mi povej", "urnik"], ["vsak dan začni z 1 uro branja", "urnik"],
    ["vsak dan od 8 do 9 štej avtomobile", "vprasanje"], ["vsak dan štej od 01, ob 8 mi povej", "vprasanje"], ["vsak dan začni ob 8 s pregledom pošte", "urnik"], [`vsak dan ob 7h ${PREIMENUJ}`, "urnik"],
  ] as const) it(`ponavljanje: ${n}`, () => { assert.equal(razumiPonavljanje(n).izid, izid); assert.equal(omenjaPonavljanje(n), true); });
});

describe("pregled diska, ki ga naročilo pričakuje", () => {
  const sme = (...besede: string[]) => pricakujeOrodje(besede, "branje_diska");
  for (const n of ["preglej sistemski disk in povej kolk je se prostora pa kera mapa v Prejeto zaseda najvec. samo beri nic ne brisi", "koliko prostora je še na disku?", "kolk prostora mam na disku", "how much space is left on the disk?", "poglej, kaj zaseda prostor na računalniku",
    "preglej disk", "kok je še prostora na disku", "kaj mi zaseda disk?", "disk je poln, ugotovi zakaj", "disk je poln, kaj lahko izbrišem?", "zanima me, koliko prostora je še na disku", "Lina, lahko preveriš, koliko prostora je na disku?", "preveri prostor na disku in mi povej",
    "počisti disk", "check the disk", "what is taking up space on my computer?", "tell me how much storage is left", "zakaj je disk poln?", "disk je poln. Kaj lahko izbrišem?", "zmanjkuje mi prostora, poglej zakaj", "disk na računalniku je skoraj poln, povej, kaj zaseda največ", "Živjo Lina! Koliko prostora imam še na disku?", "kateri program zaseda največ prostora",
    // zanikanje je stanje ali govori o brisanju, ne o pregledu
    "disk je poln, ugotovi zakaj, nič ne briši", "prostora ni več, preglej disk", "nimam več prostora na disku, poglej zakaj", "the disk is full, check what takes the space, don't delete anything", "there is no space left, check the disk", "ne vem, kaj zaseda disk, preglej ga",
    "disk je poln, zakaj?", "preveri disk, ne vem zakaj je poln", "poglej kaj zaseda največ prostora na disku, sama ne vem", "lahko pogledaš, kolk je še prostora na disku?"])
    it(`da: ${n}`, () => assert.equal(sme(n), true));
  // pregled 23. 12. 2026: po opisu stanja je prepoved postala dovoljenje; vsako zanikanje, ki ni stanje diska ali brisanje, vpraša
  for (const n of ["disk is full, don't check anything", "the disk is full, do not check it", "disk is full, no checking please", "disk is full, don't look at it", "disk is full, never check it", "disk is full, don't scan it", "disk is full, without checking anything", "disk is full, check nothing",
    "disk is full, do not check what takes the space", "my disk is full, please don't check", "the disk is full. don't check it.", "disk je poln, ne preglej ničesar", "disk je poln, nič ne preglej", "disk je poln, ne glej, kaj zaseda prostor", "zmanjkuje mi prostora, ne preglej diska", "disk je poln, nočem, da ga pregledaš",
    "disk je poln, preglej ga, ampak ne še", "the disk is full, leave it", "preveri disk, ampak ne zdaj", "kaj zaseda disk? ne, pusti", "kaj zaseda disk? nočem, da gledaš v mape", "disk is full, what usually takes space? no scanning please",
    // vprašanje, ki ne sprašuje o stanju diska
    "kolk stane disk?", "kera znamka diska je boljša?", "kje lahko kupim disk?", "kva je disk?", "what does a disk cost?", "where can I buy a disk?"])
    it(`ne: ${n}`, () => assert.equal(sme(n), false));
  for (const n of ["popravi pismo", "poišči na spletu ceno moke", "koliko je ura", "preglej disk, ampak prej me vprašaj", "ne glej diska", "Ana je rekla: »preglej disk«",
    // pripoved, opis programa in razlaga niso naročilo
    "Ana je pregledala disk", "David je preveril prostor na disku", "včeraj sem pregledal disk", "skripta, ki pregleda disk, ne dela", "napiši skripto, ki preveri prostor na disku", "program, ki pregleda disk in izpiše prostor", "razloži, kako se pregleda disk",
    "kako preverim disk?", "kaj pomeni preglej disk?", "Miha je vprašal, koliko prostora je na disku", "kupil sem nov disk", "disk je poln, Ana ga bo pregledala", "disk je poln, napiši Ani", "disk je poln, kupi novega", "Ana je pregledala disk, povej ji hvala", "Ana je rekla, da je disk poln, povej ji, naj ga zamenja", "napiši članek o disku", "samo premisli o disku", "the script checks the disk", "how do I check the disk?", "write a script that checks the disk space"]) it(`vpraša: ${n}`, () => assert.equal(sme(n), false));
  it("ukaza samega naročilo nikoli ne dovoli", async () => {
    const n = (await narociloNaloge(v("podatki"), { besede: ["preglej disk in pobriši, kar zaseda prostor"] }, dom))!;
    for (const ukaz of [["rm", "-rf", "x"], ["df", "-h"], ["du", "-sh", dom]]) assert.equal(n.dovoli({ ime: "kernel_ukaz", argumenti: { ukaz } }, [], false), null, ukaz.join(" "));
  });
  it("poznejša prepoved dovoljenje vzame", () => assert.deepEqual([sme("preglej disk", "počakaj"), sme("preglej disk", "diska ne glej več"), sme("preglej disk", "poglej še mapo Prejeto")], [false, false, true]));
});
