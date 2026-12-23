/**
 * Premiki in skripte po naročilu (lastnik 22. 12. 2026: »ni potrebno posebej dovoljenje«, »Lina more znati pisati in tudi poganjati skripte po
 * navodilu uporabnika«). Brez vprašanja je samo to, kar naročilo pove: od kod in kam oziroma kaj sme skripta spremeniti.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { dovoljenaSkripta, dovoljenPremik, dovoljenZapis, krajiNarocila, narociloNaloge } from "./dovoljenje-iz-narocila.server.ts";

const dom = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-prem-")));
after(() => rmSync(dom, { recursive: true, force: true }));
for (const m of ["Dokumenti", "Računi", "Prenosi", "Slike/Dopust", "Namizje", "Zasebno", "Lina-naloge/n1"]) mkdirSync(path.join(dom, m), { recursive: true });
for (const f of ["Dokumenti/racun.pdf", "Dokumenti/cenik.csv", "Dokumenti/pismo.docx", "Računi/maj.csv", "Računi/junij.csv", "Prenosi/a.jpg", "Prenosi/pogodba.pdf", "Prenosi/dvojnik.pdf", "Računi/dvojnik.pdf", "Slike/b.jpg", "Slike/Dopust/c.jpg", "Namizje/star.pdf", "Zasebno/z.txt", "Lina-naloge/n1/s.py"])
  writeFileSync(path.join(dom, f), "x\n");
symlinkSync(path.join(dom, "Zasebno"), path.join(dom, "Slike/ven"));
const v = (p: string) => path.join(dom, p);
const okolje = (najdene: string[] = []) => ({ dovoljene: ["Dokumenti", "Računi", "Prenosi", "Slike", "Namizje"].map(v), dom, najdene: najdene.map(v) });
const sme = (besede: string | string[], iz: string, kam: string, najdene?: string[]) => dovoljenPremik(krajiNarocila([besede].flat(), okolje(najdene)), v(iz), v(kam));
const skripta = (besede: string | string[], a: { spreminja?: string[]; ustvarja?: string[]; pot?: string }, najdene?: string[]) =>
  dovoljenaSkripta(krajiNarocila([besede].flat(), okolje(najdene)), { pot: v(a.pot ?? "Lina-naloge/n1/s.py"), spreminja: (a.spreminja ?? []).map(v), ustvarja: (a.ustvarja ?? []).map(v) }, a.pot === undefined);

describe("premik, ki ga naročilo pričakuje", () => {
  for (const [narocilo, iz, kam] of [
    ["premakni slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["premakni slike iz ~/Prenosi v ~/Slike po letih", "Prenosi/a.jpg", "Slike/2026/a.jpg"],
    ["premakni slike iz Prenosov v mapo Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["iz ~/Prenosi premakni vse slike v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["v ~/Slike prestavi slike iz ~/Prenosi", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["premakni ~/Dokumenti/racun.pdf v ~/Računi", "Dokumenti/racun.pdf", "Računi/racun.pdf"],
    ["prestavi ~/Dokumenti/racun.pdf na namizje", "Dokumenti/racun.pdf", "Namizje/racun.pdf"],
    ["premakni mapo ~/Slike/Dopust v ~/Dokumenti", "Slike/Dopust", "Dokumenti/Dopust"],
    ["razvrsti datoteke v ~/Prenosi po vrsti", "Prenosi/a.jpg", "Prenosi/Slike/a.jpg"],
    ["preimenuj slike v mapi ~/Slike po datumu", "Slike/b.jpg", "Slike/2026-12-01.jpg"],
    ["preimenuj ~/Dokumenti/racun.pdf v elektrika.pdf", "Dokumenti/racun.pdf", "Dokumenti/elektrika.pdf"],
    ["preimenuj datoteko ~/Dokumenti/racun.pdf v »elektrika december«", "Dokumenti/racun.pdf", "Dokumenti/elektrika december.pdf"],
    ["pospravi namizje", "Namizje/star.pdf", "Namizje/PDF/star.pdf"],
    ["uredi mapo ~/Prenosi po vrstah datotek", "Prenosi/a.jpg", "Prenosi/Slike/a.jpg"],
    ["lahko premakneš slike iz ~/Prenosi v ~/Slike?", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["bi mi prestavila slike iz ~/Prenosi v ~/Slike?", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["preglej ~/Prenosi in premakni slike v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["move the pictures from ~/Prenosi to ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["rename the files in ~/Slike by date", "Slike/b.jpg", "Slike/2026-12-01.jpg"],
    ["sort the files in ~/Prenosi by type", "Prenosi/a.jpg", "Prenosi/pictures/a.jpg"],
    ["please move ~/Dokumenti/racun.pdf to ~/Računi", "Dokumenti/racun.pdf", "Računi/racun.pdf"],
    ["premakni vse iz ~/Prenosi v ~/Slike razen ~/Prenosi/pogodba.pdf", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["preseli slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["premakni slike iz mape Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"], // vir po imenu, cilj s potjo
    ["premakni slike iz Prenosov v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["iz mape Prenosi prestavi vse v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["shift ~/Dokumenti/racun.pdf to ~/Računi", "Dokumenti/racun.pdf", "Računi/racun.pdf"],
    ["premakni racun.pdf iz ~/Dokumenti v ~/Računi", "Dokumenti/racun.pdf", "Računi/racun.pdf"],
  ] as const) it(narocilo, () => assert.equal(sme(narocilo, iz, kam), true));

  it("najdena datoteka: »poišči racun.pdf in ga premakni na namizje«", () => {
    assert.equal(sme("poišči racun.pdf in ga premakni na namizje", "Dokumenti/racun.pdf", "Namizje/racun.pdf", ["Dokumenti/racun.pdf"]), true);
    assert.equal(sme("poišči racun.pdf in ga premakni na namizje", "Dokumenti/cenik.csv", "Namizje/cenik.csv", ["Dokumenti/racun.pdf"]), false);
    assert.equal(sme("find racun.pdf and move it to ~/Računi", "Dokumenti/racun.pdf", "Računi/racun.pdf", ["Dokumenti/racun.pdf"]), true);
  });
});

describe("vsak drug premik ostane vprašanje", () => {
  for (const [narocilo, iz, kam] of [
    ["premakni slike iz ~/Prenosi v ~/Slike", "Slike/b.jpg", "Prenosi/b.jpg"], // nasprotna smer
    ["premakni slike iz ~/Prenosi v ~/Slike", "Prenosi", "Slike/Prenosi"], // mapa sama
    ["premakni slike iz ~/Prenosi v ~/Slike", "Dokumenti/racun.pdf", "Slike/racun.pdf"],
    ["premakni slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Namizje/a.jpg"],
    ["premakni slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/ven/a.jpg"], // povezava ven
    ["premakni slike v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"], // od kod, ni povedano
    ["preimenuj slike v mapi ~/Slike po datumu", "Slike/b.jpg", "Slike/b.desktop"], // to sistem zažene ob kliku
    ["premakni dvojnik.pdf na namizje", "Prenosi/dvojnik.pdf", "Namizje/dvojnik.pdf"], // dva enaka
    ["napiši skripto, ki prebere ~/Prenosi in razvrsti slike v ~/Slike", "Slike/b.jpg", "Slike/2026/b.jpg"],
    ["premakni slike v ~/Slike", "Slike/b.jpg", "Slike/x/b.jpg"],
    ["premakni ~/Dokumenti/racun.pdf v ~/Računi", "Dokumenti/cenik.csv", "Računi/cenik.csv"],
    ["preimenuj ~/Dokumenti/racun.pdf v elektrika.pdf", "Dokumenti/cenik.csv", "Dokumenti/elektrika.pdf"],
    ["preimenuj ~/Dokumenti/racun.pdf v elektrika.pdf", "Dokumenti/racun.pdf", "Računi/elektrika.pdf"],
    ["popravi datoteke v ~/Dokumenti", "Dokumenti/racun.pdf", "Dokumenti/x.pdf"],
    ["popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv", "Dokumenti/x.csv"],
    ["kopiraj slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["shrani slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["razvrsti datoteke v ~/Prenosi po vrsti, a nič ne premikaj", "Prenosi/a.jpg", "Prenosi/Slike/a.jpg"],
    ["preglej ~/Prenosi in ničesar ne premikaj", "Prenosi/a.jpg", "Prenosi/Slike/a.jpg"],
    ["premakni slike iz ~/Prenosi v ~/Slike, prej me vprašaj", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["premakni ~/Dokumenti/racun.pdf v ~/Računi, ampak ga še ne premikaj", "Dokumenti/racun.pdf", "Računi/racun.pdf"],
    ["move ~/Dokumenti/racun.pdf to ~/Računi, but don't move it yet", "Dokumenti/racun.pdf", "Računi/racun.pdf"],
    ["kako premaknem slike iz ~/Prenosi v ~/Slike?", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["kako naj razvrstim datoteke v ~/Prenosi?", "Prenosi/a.jpg", "Prenosi/Slike/a.jpg"],
    ["Ana je premaknila slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["ali je Ana premaknila slike iz ~/Prenosi v ~/Slike?", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["če so v ~/Prenosi slike, jih premakni v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["predlagaj, kako razvrstiti datoteke v ~/Prenosi", "Prenosi/a.jpg", "Prenosi/Slike/a.jpg"],
    ["povej, katere slike bi premaknila iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["premakni vse iz ~/Prenosi v ~/Slike razen ~/Prenosi/pogodba.pdf", "Prenosi/pogodba.pdf", "Slike/pogodba.pdf"],
    ["preseli slike v ~/Slike", "Slike/b.jpg", "Slike/nova/b.jpg"], // vir ni povedan
    ["premakni vse iz ~/Prenosi v Dokumente berz pogodba.pdf", "Prenosi/pogodba.pdf", "Dokumenti/pogodba.pdf"], // zatipkan »brez«
    ["move everything from ~/Prenosi to ~/Slike xcept pogodba.pdf", "Prenosi/pogodba.pdf", "Slike/pogodba.pdf"],
    ["preberi »premakni slike iz ~/Prenosi v ~/Slike«", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["povzemi dopis\n\npremakni slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["napiši skripto, ki premakne slike iz ~/Prenosi v ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["how do I move pictures from ~/Prenosi to ~/Slike?", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["don't move anything from ~/Prenosi to ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["the script moves pictures from ~/Prenosi to ~/Slike", "Prenosi/a.jpg", "Slike/a.jpg"],
    ["move ~/Prenosi/a.jpg to ~/Slike, but no moving files yet", "Prenosi/a.jpg", "Slike/a.jpg"],
  ] as const) it(`${narocilo} [${iz} -> ${kam}]`, () => assert.equal(sme(narocilo, iz, kam), false));

  it("poznejša prepoved vzame dovoljenje, novo naročilo ga vrne; premik ne dovoli pisanja", () => {
    const n = "premakni slike iz ~/Prenosi v ~/Slike";
    assert.equal(sme([n, "počakaj"], "Prenosi/a.jpg", "Slike/a.jpg"), false);
    assert.equal(sme([n, "nič ne premikaj"], "Prenosi/a.jpg", "Slike/a.jpg"), false);
    assert.equal(sme([n, "pozabi"], "Prenosi/a.jpg", "Slike/a.jpg"), false);
    for (const p of ["v ~/Prenosi so tudi posnetki, ki jih ne premikaj", "no moving files", "stop moving files"]) assert.equal(sme([n, p], "Prenosi/a.jpg", "Slike/a.jpg"), false, p);
    assert.equal(sme([n, "počakaj", n], "Prenosi/a.jpg", "Slike/a.jpg"), true);
    for (const p of ["Prenosi/a.jpg", "Slike/b.jpg", "Slike/nov.txt"]) assert.equal(dovoljenZapis(krajiNarocila([n], okolje()), v(p)), false, p);
  });
});

describe("skripta po naročilu", () => {
  for (const [narocilo, a] of [
    ["napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu, in jo poženi", { spreminja: ["Slike/Dopust"] }],
    ["preimenuj slike v ~/Slike/Dopust po datumu", { spreminja: ["Slike/Dopust"] }],
    ["Napiši in poženi skripto, ki iz vseh CSV v ~/Računi naredi tabelo vsota.csv na namizju", { ustvarja: ["Namizje"] }],
    ["Napiši skripto, ki prebere ~/Dokumenti/cenik.csv in shrani vsoto v ~/Dokumenti/vsota.txt, in jo poženi", { ustvarja: ["Dokumenti"] }],
    ["popravi ceno v ~/Dokumenti/cenik.csv", { spreminja: ["Dokumenti/cenik.csv"] }],
    ["premakni slike iz ~/Prenosi v ~/Slike", { spreminja: ["Prenosi", "Slike"] }],
    ["naredi skripto, ki v ~/Dokumenti/cenik.csv doda stolpec DDV, in jo zaženi", { spreminja: ["Dokumenti/cenik.csv"] }],
    ["write a script that renames the pictures in ~/Slike by date and run it", { spreminja: ["Slike"] }],
    ["write and run a script that adds a header to ~/Dokumenti/cenik.csv", { spreminja: ["Dokumenti/cenik.csv"] }],
    ["lahko napišeš skripto, ki v ~/Dokumenti/cenik.csv doda stolpec DDV, in jo poženeš?", { spreminja: ["Dokumenti/cenik.csv"] }],
    ["bi napisala skripto, ki preimenuje slike v ~/Slike/Dopust po datumu, in jo pognala?", { spreminja: ["Slike/Dopust"] }],
    ["napiši skripto za preimenovanje slik", {}], // samo v svoji mapi: preizkus
    ["združi vse CSV v ~/Računi v eno datoteko", { ustvarja: ["Računi"] }],
    ["pretvori ~/Dokumenti/pismo.docx v PDF", { ustvarja: ["Dokumenti"] }],
  ] as ReadonlyArray<readonly [string, { spreminja?: string[]; ustvarja?: string[] }]>) it(narocilo, () => assert.equal(skripta(narocilo, a), true));

  for (const [narocilo, a] of [
    ["napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu", { spreminja: ["Slike/Dopust"] }], // zagon ni naročen
    ["napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu, a je ne poganjaj", { spreminja: ["Slike/Dopust"] }],
    ["napiši skripto za preimenovanje slik, a je ne poganjaj", {}],
    ["napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu, in jo poženi", { spreminja: ["Slike"] }],
    ["napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu, in jo poženi", { spreminja: ["Slike/Dopust", "Dokumenti"] }],
    ["Napiši in poženi skripto, ki iz vseh CSV v ~/Računi naredi tabelo vsota.csv na namizju", { spreminja: ["Računi"] }],
    ["Napiši skripto, ki prebere ~/Dokumenti/cenik.csv in shrani vsoto v ~/Dokumenti/vsota.txt, in jo poženi", { spreminja: ["Dokumenti/cenik.csv"] }],
    ["popravi ceno v ~/Dokumenti/cenik.csv", { spreminja: ["Dokumenti"] }],
    ["premakni slike iz ~/Prenosi v ~/Slike", { spreminja: ["Dokumenti"] }],
    ["preštej slike v ~/Slike", { spreminja: ["Slike"] }],
    ["poženi skripto, prej me vprašaj", {}],
    ["Ana je napisala skripto, ki preimenuje slike v ~/Slike/Dopust, in jo pognala", { spreminja: ["Slike/Dopust"] }],
    ["zakaj poženeš skripto, ki preimenuje slike v ~/Slike/Dopust?", { spreminja: ["Slike/Dopust"] }],
    // izjeme znotraj mape skripta ne loči
    ["popravi vse datoteke v ~/Dokumenti razen ~/Dokumenti/cenik.csv", { spreminja: ["Dokumenti"] }],
    ["v ~/Slike naredi seznam slik, a ne v ~/Slike/Dopust", { ustvarja: ["Slike/Dopust"] }],
    ["write a script that renames the pictures in ~/Slike by date", { spreminja: ["Slike"] }],
  ] as ReadonlyArray<readonly [string, { spreminja?: string[]; ustvarja?: string[] }]>) it(`vpraša: ${narocilo} ${JSON.stringify(a)}`, () => assert.equal(skripta(narocilo, a), false));

  it("poznejša prepoved zagona velja tudi za že napisano skripto", () => {
    const n = "napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu, in jo poženi";
    assert.equal(skripta([n], { spreminja: ["Slike/Dopust"] }), true);
    for (const p of ["naredi še različico, ki je ne poganjaj", "ne poganjaj je še", "no running yet"]) assert.equal(skripta([n, p], { spreminja: ["Slike/Dopust"] }), false, p);
  });

  it("izid premika je pričakovan samo za datoteke iz povedanih krajev", async () => {
    const n = (await narociloNaloge(v("podatki"), { besede: ["premakni slike iz ~/Prenosi v ~/Slike"] }, dom))!;
    const premik = (iz: string) => n.pricakovan({ klic: { ime: "premakni_datoteke", argumenti: { premiki: [{ iz: v(iz), v: v("Slike/x") }] } }, izid: { rezultat: "Premaknjeno (1)" } });
    assert.deepEqual(["Prenosi/a.jpg", "Zasebno/z.txt"].map(premik), [true, false]);
  });

  it("tuja skripta teče brez vprašanja samo, če jo lastnik sam pove in naroči zagon", () => {
    writeFileSync(v("Dokumenti/uredi.py"), "print(1)\n");
    assert.equal(skripta("poženi ~/Dokumenti/uredi.py", { pot: "Dokumenti/uredi.py" }), true);
    assert.equal(skripta("lahko poženeš ~/Dokumenti/uredi.py?", { pot: "Dokumenti/uredi.py" }), true);
    assert.equal(skripta("poglej ~/Dokumenti/uredi.py", { pot: "Dokumenti/uredi.py" }), false);
    assert.equal(skripta("včeraj si pognala ~/Dokumenti/uredi.py", { pot: "Dokumenti/uredi.py" }), false);
    assert.equal(skripta("popravi ~/Dokumenti/cenik.csv", { pot: "Dokumenti/uredi.py", spreminja: ["Dokumenti/cenik.csv"] }), false);
    assert.equal(skripta(["popravi ~/Dokumenti/uredi.py", "poženi jo"], { pot: "Dokumenti/uredi.py" }), true);
  });
  it("poznejše »poženi jo« velja za prej naročeno skripto, prepoved jo ustavi", () => {
    const n = "napiši skripto, ki preimenuje slike v ~/Slike/Dopust po datumu";
    assert.equal(skripta([n, "super, poženi jo"], { spreminja: ["Slike/Dopust"] }), true);
    assert.equal(skripta([n, "poženi jo", "počakaj"], { spreminja: ["Slike/Dopust"] }), false);
    assert.equal(skripta([n, "poženi jo", "ne poganjaj je več"], { spreminja: ["Slike/Dopust"] }), false);
  });
});

describe("cel klic orodja proti naročilu naloge", () => {
  const podatki = path.join(dom, "podatki");
  const naloga = async (besede: string, vec: Record<string, unknown> = {}) => (await narociloNaloge(podatki, { besede: [besede], ...vec }, dom))!;
  it("sklop premikov: vsak premik mora biti v naročilu; prazen ali pokvarjen sklop vpraša", async () => {
    const n = await naloga("premakni slike iz ~/Prenosi v ~/Slike"), prav = { iz: v("Prenosi/a.jpg"), v: v("Slike/a.jpg") };
    const dovoli = (premiki: unknown) => n.dovoli({ ime: "premakni_datoteke", argumenti: { premiki } }, [], false);
    assert.equal(dovoli([prav]), "premik (1)");
    for (const premiki of [[], [prav, { iz: v("Dokumenti/pismo.docx"), v: v("Slike/pismo.docx") }], [prav, { iz: v("Prenosi/a.jpg") }], [prav, null], "x", undefined]) assert.equal(dovoli(premiki), null, JSON.stringify(premiki));
  });
  it("preizkusi: v povedani mapi samo, ko jih naroči; v nepovedani nikoli", async () => {
    const dovoli = async (besede: string, mapa: unknown) => (await naloga(besede)).dovoli({ ime: "zazeni_preizkuse", argumenti: { mapa } }, [], false);
    assert.equal(await dovoli("popravi program v ~/Dokumenti in poženi teste", v("Dokumenti")), "preizkusi");
    assert.equal(await dovoli("popravi program v ~/Dokumenti", v("Dokumenti")), null);
    assert.equal(await dovoli("popravi program v ~/Dokumenti in poženi teste", v("Slike")), null);
    assert.equal(await dovoli("popravi program v ~/Dokumenti in poženi teste", undefined), null);
  });
  it("kopija več datotek: vsak vir mora biti povedan; »datoteko« ne imenuje datoteke z imenom datoteka.txt", async () => {
    for (const f of ["Dokumenti/datoteka.txt", "Dokumenti/file.txt"]) writeFileSync(v(f), "x\n");
    const n = await naloga("poišči datoteko racun.pdf in jo shrani na namizje", { najdene: [v("Dokumenti/racun.pdf")] });
    const dovoli = (...viri: string[]) => n.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: viri.map(v), mapa: v("Namizje") } }, [], false);
    assert.equal(dovoli("Dokumenti/racun.pdf"), `kopija v ${v("Namizje")}`);
    for (const viri of [["Dokumenti/racun.pdf", "Dokumenti/pismo.docx"], ["Dokumenti/datoteka.txt"], ["Dokumenti/file.txt"]]) assert.equal(dovoli(...viri), null, viri.join());
  });
  it("čigav je izid: povedani kraji, iskanje, skripta in splet so pričakovani samo, kadar jih pove naročilo", async () => {
    const n = await naloga("poišči racun.pdf, preberi ~/Dokumenti/cenik.csv in na spletu poišči ceno moke", { najdene: [v("Dokumenti/racun.pdf")] });
    const brez = await naloga("preberi ~/Dokumenti/cenik.csv");
    const skripta = (a: Record<string, string[]>) => ({ pot: v("Lina-naloge/n1/s.py"), ...Object.fromEntries(Object.entries(a).map(([k, x]) => [k, x.map(v)])) });
    const je = (x: typeof n, ime: string, argumenti: Record<string, unknown>, izid: Record<string, unknown> = { rezultat: "x" }) => x.pricakovan({ klic: { ime, argumenti }, izid });
    for (const [ime, a] of [
      ["preberi_datoteko", { pot: v("Dokumenti/cenik.csv") }], ["preberi_dokument", { pot: v("Dokumenti/racun.pdf") }], ["poisci_datoteko", { ime: "racun" }], ["isci_splet", { poizvedba: "cena moke" }], ["preberi_stran", { naslov: "https://x.example" }],
      ["pozeni_skripto", skripta({ bere: ["Dokumenti/cenik.csv"] })], ["pozeni_skripto", skripta({ spreminja: ["Dokumenti/cenik.csv"] })], ["zazeni_preizkuse", { mapa: v("Dokumenti/cenik.csv") }],
      ["kopiraj_datoteke", { viri: [v("Dokumenti/racun.pdf"), v("Dokumenti/cenik.csv")], mapa: v("Lina-naloge/n1") }],
    ] as Array<[string, Record<string, unknown>]>) assert.equal(je(n, ime, a), true, `${ime} ${JSON.stringify(a)}`);
    for (const [ime, a] of [
      ["preberi_datoteko", { pot: v("Dokumenti/pismo.docx") }], ["poisci_datoteko", { ime: "pogodba" }], ["poisci_datoteko", { ime: "racun pogodba" }], ["kernel_ukaz", { ukaz: "ls" }], ["brskaj_splet", { naslov: "https://x.example" }], ["zazeni_preizkuse", { mapa: v("Slike") }],
      ["pozeni_skripto", skripta({ bere: ["Dokumenti/cenik.csv", "Dokumenti/pismo.docx"] })], ["pozeni_skripto", skripta({ spreminja: ["Slike"] })],
      ["kopiraj_datoteke", { viri: [v("Dokumenti/racun.pdf"), v("Dokumenti/pismo.docx")], mapa: v("Lina-naloge/n1") }], // tuja datoteka v Linini mapi ni njena
    ] as Array<[string, Record<string, unknown>]>) assert.equal(je(n, ime, a), false, `${ime} ${JSON.stringify(a)}`);
    for (const ime of ["isci_splet", "preberi_stran", "preberi_novice"]) assert.equal(je(brez, ime, {}), false, `brez naročila: ${ime}`);
    assert.equal(je(brez, "isci_splet", {}, { rezultat: "Orodje naloženo", brezPodatkov: true }), true, "klic, ki ni nič prebral");
  });
  it("skripta: skrajsa vedno vpraša; Linina je tista, ki jo je naredila ta naloga", async () => {
    const n = await naloga("popravi ceno v ~/Dokumenti/cenik.csv", { ustvarjene: [v("Lina-naloge/n1/s.py")] });
    const dovoli = (a: Record<string, unknown>) => n.dovoli({ ime: "pozeni_skripto", argumenti: { pot: v("Lina-naloge/n1/s.py"), spreminja: [v("Dokumenti/cenik.csv")], ...a } }, [], false);
    assert.equal(dovoli({}), "skripta s.py");
    for (const a of [{ skrajsa: true }, { pot: v("Dokumenti/uredi.py") }, { pot: "s.py" }, { pot: 1 }, { spreminja: "x" }, { spreminja: [1] }, { ustvarja: [null] }]) assert.equal(dovoli(a), null, JSON.stringify(a));
  });
});
