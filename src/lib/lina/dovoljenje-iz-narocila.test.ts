/**
 * Dovoljenje iz naročila (lastnik 22. 12. 2026): »Lina lahko dobi dovoljenje za uporabo interneta ali uporabo računalnika tudi iz konteksta, kjer
 * uporabnik pričakuje, da bo to Lina naredila.« Preizkus drži obe smeri: kar naročilo pričakuje, je dovoljeno; vse drugo ostane vprašanje.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { dovoljenZapis, jeDeloZDatotekami, krajiNarocila, pricakujeOrodje } from "./dovoljenje-iz-narocila.server.ts";
import { dodajBesede, NEDOKAZANO } from "./projekt.ts";

const dom = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-dov-")));
after(() => rmSync(dom, { recursive: true, force: true }));
for (const m of ["Dokumenti", "Računi", "Slike stare", "Projekti/stran/src", "Projekti/drugo", "Zasebno", "Namizje"]) mkdirSync(path.join(dom, m), { recursive: true });
for (const f of ["Dokumenti/cenik.csv", "Dokumenti/nakup.txt", "Dokumenti/racuni-november.csv", "Projekti/stran/src/a.js", "Projekti/stran/README.md", "Projekti/drugo/b.js", "Računi/maj.csv", "Računi/nakup.txt", "Namizje/star.pdf", "gorivo.js"]) writeFileSync(path.join(dom, f), "x\n");
symlinkSync(path.join(dom, "Zasebno"), path.join(dom, "Projekti/stran/ven"));
const dovoljene = ["Dokumenti", "Računi", "Slike stare", "Projekti", "Namizje"].map((m) => path.join(dom, m));

/** Ali sme Lina po tem naročilu brez vprašanja pisati v to pot (relativno na domačo mapo). */
const sme = (besede: string | string[], pot: string, mapa?: string) =>
  dovoljenZapis(krajiNarocila([besede].flat(), { dovoljene, dom, ...(mapa ? { mapa: path.join(dom, mapa) } : {}) }), path.join(dom, pot));

describe("zapis, ki ga naročilo pričakuje", () => {
  for (const [narocilo, ...poti] of [
    ["v ~/Dokumenti/nakup.txt dodaj mleko", "Dokumenti/nakup.txt"],
    ["dodaj mleko in kruh v ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["Lina, prosim dopiši v datoteko ~/Dokumenti/nakup.txt še maslo", "Dokumenti/nakup.txt"],
    ["v ~/Dokumenti/nakup.txt dodaj: mleko, kruh, ne pozabi masla", "Dokumenti/nakup.txt"],
    ["preberi ~/Dokumenti/cenik.csv in popravi ceno moke na 2,10", "Dokumenti/cenik.csv"],
    ["sestej zneske v ~/Dokumenti/racuni-november.csv in vsoto zapisi v vsota.txt v isto mapo", "Dokumenti/vsota.txt"],
    ["primerjaj ~/Dokumenti/cenik.csv z ~/Dokumenti/nakup.txt in razlike shrani v ~/Dokumenti/razlike.txt", "Dokumenti/razlike.txt"],
    ["popravi napake v ~/Projekti/stran", "Projekti/stran/src/a.js", "Projekti/stran/src/nov.js", "Projekti/stran/README.md"],
    ["popravi ~/Projekti/stran, gumb za prijavo ne dela", "Projekti/stran/src/a.js"],
    ["dodaj temni način v projekt ~/Projekti/stran", "Projekti/stran/src/tema.css", "Projekti/stran/src/a.js"],
    ["popravi ~/Projekti/stran/src/a.js in ~/Projekti/drugo/b.js", "Projekti/stran/src/a.js", "Projekti/drugo/b.js"],
    ["v mapi Računi naredi tabelo vseh zneskov in jo shrani kot vsota.csv", "Računi/vsota.csv", "Računi/tabela.csv"],
    ["v Dokumentih ustvari datoteko seznam.md z mlekom in kruhom", "Dokumenti/seznam.md"],
    ["fix the bug in ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    ["please add milk to ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["lahko spreminjaš vse v ~/Projekti/stran", "Projekti/stran/src/a.js"],
    ["dovolim ti spreminjati mapo Računi", "Računi/maj.csv"],
    ["poišči datoteko pogodba.pdf in jo shrani na namizje", "Namizje/pogodba.pdf"],
    ["najdi zadnji račun za elektriko in ga kopiraj v ~/Dokumenti", "Dokumenti/elektrika.pdf"],
    ["find the contract and copy it to ~/Dokumenti", "Dokumenti/contract.pdf"],
    ["na seznam ~/Dokumenti/nakup.txt dodaj mleko", "Dokumenti/nakup.txt"],
    ["dodaj mleko, kruh in maslo v ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["zapiši v ~/Dokumenti/dnevnik.txt, da sem danes tekel", "Dokumenti/dnevnik.txt"],
    ["Preglej ~/Projekti/stran. Popravi napake.", "Projekti/stran/src/a.js"],
    ["popravi cenik.csv", "Dokumenti/cenik.csv"],
    ["Pozdravljena Lina, popravi cenik.csv", "Dokumenti/cenik.csv"],
    ["popravi vse v ~/Projekti razen ~/Projekti/drugo", "Projekti/stran/src/a.js"],
    ["ali lahko popraviš ~/Projekti/stran/src/a.js?", "Projekti/stran/src/a.js"],
    ["rad bi, da dopolniš ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["Naloga: popravi napake v ~/Projekti/stran", "Projekti/stran/src/a.js"],
    ["kopiraj ~/Projekti/stran/README.md na namizje", "Namizje/README.md"],
    ["poišči cenik.csv in popravi ceno moke na 2,10", "Dokumenti/cenik.csv"],
    ["preberi ~/Dokumenti/cenik.csv in v ~/Dokumenti/razlike.txt zapiši povzetek", "Dokumenti/razlike.txt"],
    ["preberi ~/Dokumenti/cenik.csv, v ~/Dokumenti/razlike.txt pa zapiši povzetek", "Dokumenti/razlike.txt"],
    ["v ~/Dokumenti/nakup.txt in ~/Dokumenti/cenik.csv dodaj mleko", "Dokumenti/nakup.txt", "Dokumenti/cenik.csv"],
    ["read ~/Dokumenti/cenik.csv and in ~/Dokumenti/razlike.txt write a summary", "Dokumenti/razlike.txt"],
    ["lahko poiščeš cenik.csv in ga shraniš na namizje?", "Namizje/cenik.csv"],
    ["bi mi poiskala račun za elektriko in ga shranila v ~/Dokumenti?", "Dokumenti/elektrika.pdf"],
    ["a mi lahko najdeš račun in ga daš na namizje", "Namizje/racun.pdf"],
    ["can you find the contract and save it to ~/Dokumenti?", "Dokumenti/contract.pdf"],
    ["lahko prebereš ~/Dokumenti/cenik.csv in popraviš ceno moke?", "Dokumenti/cenik.csv"],
    ["lahko poiščeš račun in pogodbo in ju shraniš na namizje?", "Namizje/racun.pdf"],
    ["želim, da poiščeš račun in ga shraniš na namizje", "Namizje/racun.pdf"],
    ["I want you to find the contract and save it to ~/Dokumenti", "Dokumenti/contract.pdf"],
    ["Lina poišče cenik.csv in ga shrani na namizje", "Namizje/cenik.csv"],
    ["Račun za elektriko poišči in ga shrani na namizje", "Namizje/racun.pdf"],
    // stavek o napaki ni opis tujega dela: »in popravi« je naročilo
    ["ugotovi zakaj ~/Projekti/stran ne dela in popravi napake", "Projekti/stran/src/a.js"],
    ["preveri, zakaj ~/Projekti/stran ne dela, in popravi napake", "Projekti/stran/src/a.js"],
    ["poglej zakaj ~/Projekti/stran/src/a.js javi napako in jo popravi", "Projekti/stran/src/a.js"],
    ["razišči, zakaj se ~/Projekti/stran ne odpre in popravi", "Projekti/stran/src/a.js"],
    ["~/Projekti/stran ne dela, popravi napako", "Projekti/stran/src/a.js"],
    ["~/Projekti/stran se ne odpre. Popravi jo.", "Projekti/stran/src/a.js"],
    ["preveri ali stran dela in popravi ~/Projekti/stran", "Projekti/stran/src/a.js"],
    ["gumb Shrani ne dela in popravi ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    ["razloži, kako dela ~/Projekti/stran, in popravi ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["poglej kodo, ki bere ~/Dokumenti/cenik.csv, in popravi ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    // za opisom programa (vejica pred veznikom) je spet naročilo Lini
    ["Napiši skripto, ki prebere ~/Dokumenti/cenik.csv, in vsoto zapiši v ~/Dokumenti/vsota.txt", "Dokumenti/vsota.txt"],
    ["Bi lahko shranili tabelo v ~/Dokumenti/tabela.csv?", "Dokumenti/tabela.csv"],
    ["Lina, edit ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["hey fix the total in ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["prepiši tabelo v ~/Dokumenti/tabela.csv", "Dokumenti/tabela.csv"],
    ["spravi povzetek v mapo Dokumenti", "Dokumenti/povzetek.txt"],
    ["popravi ~/Dokumenti/cenik.csv in mi povej, ko je končano", "Dokumenti/cenik.csv"],
    ["fix ~/Dokumenti/cenik.csv and tell me when it's done", "Dokumenti/cenik.csv"],
    ["Popravi, prosim, ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["Bi bila tako prijazna, da popraviš ~/Dokumenti/cenik.csv?", "Dokumenti/cenik.csv"],
  ] as const)
    it(narocilo, () => { for (const p of poti) assert.equal(sme(narocilo, p), true, p); });

  it("poznejše sporočilo doda kraj", () => {
    assert.equal(sme(["preglej ~/Projekti/stran", "popravi napake v ~/Projekti/stran"], "Projekti/stran/src/a.js"), true);
    assert.equal(sme(["popravi napake v ~/Projekti/stran", "super, nadaljuj"], "Projekti/stran/src/a.js"), true);
  });
  it("nad mejo dolžine projekta prejšnjih omejitev ni več mogoče upoštevati: dovoljenja ni", () => {
    const veliko = Array.from({ length: 199 }, (_, i) => `v redu ${i}`);
    const besede = ["popravi ~/Projekti razen ~/Projekti/stran/src", ...veliko, "popravi ~/Projekti/stran"].reduce<string[]>((v, b) => dodajBesede(v, b), []);
    assert.equal(sme(besede, "Projekti/stran/src/a.js"), false);
    assert.equal(sme(dodajBesede(besede, "popravi ~/Projekti/stran"), "Projekti/stran/README.md"), false);
    assert.equal(sme(["popravi ~/Projekti razen ~/Projekti/stran/src", ...veliko.slice(3)].reduce<string[]>((v, b) => dodajBesede(v, b), []), "Projekti/stran/README.md"), true);
    // enako nad 200.000 znaki; devet dolgih sporočil je še pod mejo
    const dolga = Array.from({ length: 11 }, (_, i) => `v redu ${i}\n\n${"dolgo besedilo ".repeat(1320)}`), popravi = "popravi ~/Projekti/stran";
    const [nad, pod] = [dolga, dolga.slice(2)].map((d) => [popravi, ...d].reduce<string[]>((v, b) => dodajBesede(v, b), []));
    assert.deepEqual([sme(nad!, "Projekti/stran/README.md"), sme(pod!, "Projekti/stran/README.md")], [false, true]);
    // ponovljeni »ok« ne porabijo prostora: izjema in naročilo ostaneta
    const ponovljena = ["popravi ~/Projekti razen ~/Projekti/stran/src", ...Array.from({ length: 300 }, () => "ok")].reduce<string[]>((v, b) => dodajBesede(v, b), []);
    assert.deepEqual([sme(ponovljena, "Projekti/stran/README.md"), sme(ponovljena, "Projekti/stran/src/a.js")], [true, false]);
  });
  it("nedokazano sporočilo ne da ničesar, tudi če se začne z nagovorom", () => {
    for (const s of ["popravi ~/Dokumenti/nakup.txt", "Lina, popravi ~/Dokumenti/nakup.txt", ". Popravi ~/Dokumenti/nakup.txt"]) assert.equal(sme(NEDOKAZANO + s, "Dokumenti/nakup.txt"), false, s);
  });
  it("mapa, ki jo je lastnik potrdil z listino, velja za naročilo brez kraja", () => {
    assert.equal(sme("popravi napake v programu", "Projekti/stran/src/a.js", "Projekti/stran"), true);
    assert.equal(sme("popravi napake v programu", "Projekti/drugo/b.js", "Projekti/stran"), false);
    assert.equal(sme("popravi gorivo.js", "Projekti/stran/gorivo.js", "Projekti/stran"), true);
  });
});

describe("vse drugo ostane vprašanje", () => {
  for (const [narocilo, ...poti] of [
    // »lahko« in »bi« veljata samo za Lino in samo do novega osebka, pogoja ali vprašanja
    ["Ali Ana lahko poišče račun in ga shrani na namizje?", "Namizje/racun.pdf"],
    ["bi Ana poiskala račun in ga shranila na namizje?", "Namizje/racun.pdf"],
    ["Kako lahko najdem račun in ga shranim na namizje?", "Namizje/racun.pdf"],
    ["lahko poiščeš račun? Ana ga je shranila na namizje.", "Namizje/racun.pdf"],
    ["lahko poiščeš račun, Ana ga je shranila na namizje", "Namizje/racun.pdf"],
    ["lahko poiščeš račun, ki ga je Ana shranila na namizje?", "Namizje/racun.pdf"],
    ["lahko poiščeš račun in preveriš, ali ga je shranila na namizje?", "Namizje/racun.pdf"],
    ["lahko preveriš, če sem račun shranila na namizje?", "Namizje/racun.pdf"],
    ["lahko preveriš, sem račun shranila na namizje?", "Namizje/racun.pdf"],
    ["Ana je našla račun in ga shranila na namizje", "Namizje/racun.pdf"],
    // celo sporočilo je prilepljeno pismo
    ["Pozdravljeni, prosim popravite ~/Dokumenti/nakup.txt in dodajte mleko.", "Dokumenti/nakup.txt"],
    ["Spoštovani! Shranite račun na namizje.", "Namizje/racun.pdf"],
    ["Dear Ana, please fix ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["can Ana find the contract and save it to ~/Dokumenti?", "Dokumenti/contract.pdf"],
    ["did you find the contract and save it to ~/Dokumenti?", "Dokumenti/contract.pdf"],
    // opis tujega dela: »popravi« in »shrani« sta tu 3. oseba
    ["razloži, kako skripta prebere ~/Dokumenti/cenik.csv in popravi ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["razloži mi kako program prebere ~/Dokumenti/cenik.csv in popravi ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["Skripta prebere ~/Dokumenti/cenik.csv in popravi ~/Dokumenti/nakup.txt.", "Dokumenti/nakup.txt"],
    ["Preveri, ali skripta prebere ~/Dokumenti/cenik.csv in popravi ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["Preveri program, ki prebere ~/Dokumenti/cenik.csv in popravi ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["povej, zakaj ~/Projekti/stran ne dela", "Projekti/stran/src/a.js"],
    ["ugotovi zakaj ~/Projekti/stran ne dela in napiši poročilo", "Projekti/stran/src/a.js"],
    ["ugotovi zakaj ~/Projekti/stran ne dela in ničesar ne popravi", "Projekti/stran/src/a.js"],
    ["~/Projekti/stran ne dela. Ne popravi je, samo povej zakaj.", "Projekti/stran/src/a.js"],
    ["Ana popravi ~/Dokumenti/cenik.csv in shrani v ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt", "Dokumenti/cenik.csv"],
    ["Ana lahko poišče račun in ga shrani na namizje", "Namizje/racun.pdf"],
    ["Ana can find the contract and save it to ~/Dokumenti", "Dokumenti/contract.pdf"],
    ["how can I open ~/Dokumenti/cenik.csv and save it to ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["v ~/Projekti/stran/README.md dodaj povezavo na Dokumenti", "Dokumenti/x.txt"],
    ["dodaj povezavo na Računi", "Računi/x.txt"],
    // branje in vprašanje
    ["preglej ~/Projekti/stran in povej, kaj bi popravil", "Projekti/stran/src/a.js", "Projekti/stran/POROCILO.md"],
    ["kako popravim ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    ["kaj naj spremenim v ~/Projekti/stran?", "Projekti/stran/src/a.js"],
    ["preberi ~/Dokumenti/cenik.csv in povzemi", "Dokumenti/cenik.csv"],
    // drugi kraj, soseda in podobno ime
    ["v ~/Dokumenti/nakup.txt dodaj mleko", "Dokumenti/cenik.csv", "Računi/nakup.txt", "Dokumenti/nakup.txt.bak"],
    ["popravi napake v ~/Projekti/stran", "Projekti/drugo/b.js", "Projekti/stran2/a.js", "Projekti/a.js", "Dokumenti/a.txt"],
    ["popravi napake v ~/Projekti/stran", "Projekti/stran/ven/a.txt"],
    // vir ni cilj
    ["primerjaj ~/Dokumenti/cenik.csv z ~/Dokumenti/nakup.txt in razlike shrani v ~/Dokumenti/razlike.txt", "Dokumenti/cenik.csv", "Dokumenti/nakup.txt"],
    ["dopolni ~/Dokumenti/nakup.txt s podatki iz ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["dopolni ~/Dokumenti/nakup.txt s podatki iz ~/Dokumenti/cenik.csv in ~/Dokumenti/racuni-november.csv", "Dokumenti/racuni-november.csv"],
    ["popravi ~/Projekti/stran/src/a.js po vzoru ~/Projekti/drugo/b.js", "Projekti/drugo/b.js"],
    ["naredi povzetek datoteke ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv", "Dokumenti/povzetek.md"],
    ["preberi ~/Dokumenti/cenik.csv in v ~/Dokumenti/razlike.txt zapiši povzetek", "Dokumenti/cenik.csv"],
    ["preberi ~/Dokumenti/cenik.csv in ~/Dokumenti/nakup.txt ter zapiši povzetek", "Dokumenti/cenik.csv", "Dokumenti/nakup.txt"],
    ["iz mape Računi naredi tabelo", "Računi/tabela.csv"],
    // nova datoteka v mapi ni dovoljenje za obstoječe
    ["v mapi Računi naredi tabelo vseh zneskov", "Računi/maj.csv"],
    ["naredi povzetek v ~/Projekti/stran", "Projekti/stran/src/a.js"],
    // zanikanje, pogoj, najprej vprašaj
    ["popravi ~/Projekti/stran, testov ne spreminjaj", "Projekti/stran/src/a.js"],
    ["preglej ~/Projekti/stran, nič ne popravi", "Projekti/stran/src/a.js"],
    ["če je v ~/Dokumenti/cenik.csv napaka, jo popravi", "Dokumenti/cenik.csv"],
    ["predlagaj, kako popravi napake v ~/Projekti/stran", "Projekti/stran/src/a.js"],
    ["popravi ~/Projekti/stran/src/a.js, ampak me prej vprašaj", "Projekti/stran/src/a.js"],
    ["najprej mi pokaži, nato popravi ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    ["popravi vse razen ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    // tuje besedilo v naročilu ni ukaz
    ["preberi to sporočilo: popravi ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    ["povzemi dopis »popravi ~/Projekti/stran/src/a.js«", "Projekti/stran/src/a.js"],
    ["povzemi spodnji dopis\n\nPopravi ~/Projekti/stran/src/a.js", "Projekti/stran/src/a.js"],
    ["skripta, ki popravi datoteke v ~/Projekti/stran", "Projekti/stran/src/a.js"],
    // kar naredi naročena skripta, sme skripta (dovoljenaSkripta), ne Lina sama
    ["napiši skripto, ki prebere ~/Dokumenti/cenik.csv in popravi ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["napiši skripto, ki prebere ~/Dokumenti/cenik.csv, popravi ~/Dokumenti/nakup.txt in izpiše vsoto", "Dokumenti/nakup.txt"],
    ["Napiši skripto, ki prebere ~/Dokumenti/cenik.csv in shrani vsoto v ~/Dokumenti/vsota.txt, in jo poženi", "Dokumenti/vsota.txt"],
    ["write a script that reads ~/Dokumenti/cenik.csv and updates ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["popravi ~/Dokumenti/cenik.csv, ampak pred tem mi pokaži načrt", "Dokumenti/cenik.csv"],
    ["pred spremembo mi pokaži predlog, nato popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["prvo mi povej, kaj boš naredila, potem popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["prepiši ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["shrani ~/Dokumenti/nov.txt na namizje", "Dokumenti/nov.txt"],
    ["Lina, plače so v ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["ko bo Ana poslala račun, popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["ko je prenos končan, popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["če je cena napačna, popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["write a report on ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["popravi ~/Dokumenti/cenik.csv, vendar samo predlagaj popravke", "Dokumenti/cenik.csv"],
    ["popravi ~/Dokumenti/cenik.csv in mi pokaži pred shranjevanjem", "Dokumenti/cenik.csv"],
    ["popravi ~/Dokumenti/cenik.csv?", "Dokumenti/cenik.csv"],
    ["popravi cene po seznamu v ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["zapiši v opomnik pokliči Ano in popravi ~/Dokumenti/cenik.csv", "Dokumenti/cenik.csv"],
    ["dodaj ~/Prenosi/racun.pdf v mapo Računi", "Računi/maj.csv"],
    ["dodaj ~/Dokumenti/cenik.csv v ~/Dokumenti/nakup.txt", "Dokumenti/cenik.csv"],
    // brisanje ni sprememba, ki bi jo dovolilo naročilo
    ["izbriši mleko iz ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    // zunaj dovoljenih map
    ["popravi ~/gorivo.js", "gorivo.js"],
    ["popravi ~/Zasebno/a.txt", "Zasebno/a.txt"],
    ["poišči datoteko pogodba.pdf in jo shrani na namizje", "Namizje/star.pdf", "Dokumenti/pogodba.pdf"],
    ["skopiraj ~/Dokumenti/cenik.csv na namizje", "Dokumenti/cenik.csv", "Dokumenti/nov.csv"],
    ["v ~/Dokumenti/nakup.txt ne dodajaj ničesar", "Dokumenti/nakup.txt"],
    ["never add anything to ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["popravi nakup.txt", "Dokumenti/nakup.txt", "Računi/nakup.txt"],
    ["Preberi ~/Dokumenti/cenik.csv. Nato popravi stran.", "Dokumenti/cenik.csv"],
    ["preberi ~/Dokumenti/cenik.csv in naredi povzetek", "Dokumenti/cenik.csv"],
    ["napiši skripto, ki prešteje besede v ~/Dokumenti/nakup.txt, in jo poženi", "Dokumenti/nakup.txt"],
    ["popravi ~/Projekti/stran, kot piše v ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["dodaj mleko, a ne v ~/Dokumenti/nakup.txt", "Dokumenti/nakup.txt"],
    ["prevedi ~/Dokumenti/nakup.txt v nemščino", "Dokumenti/nakup.txt"],
    ["v mapi Računi popravi maj.csv", "Računi/nakup.txt"],
  ] as const)
    it(narocilo.replace(/\n/g, " / "), () => { for (const p of poti) assert.equal(sme(narocilo, p), false, p); });

  it("poznejša prepoved ali »počakaj« dovoljenje vzame, novo naročilo ga da znova", () => {
    const prvo = "popravi napake v ~/Projekti/stran";
    for (const drugo of ["počakaj", "ne spreminjaj več", "ustavi se", "testov ne popravljaj"]) assert.equal(sme([prvo, drugo], "Projekti/stran/src/a.js"), false, drugo);
    assert.equal(sme([prvo, "počakaj", "popravi ~/Projekti/stran/src/a.js"], "Projekti/stran/src/a.js"), true);
    assert.equal(sme([prvo, "počakaj", "popravi ~/Projekti/stran/src/a.js"], "Projekti/stran/README.md"), false);
  });
  it("izvzeto velja, dokler ga lastnik sam ne naroči", () => {
    const prvo = "popravi napake v ~/Projekti razen v ~/Projekti/drugo";
    assert.equal(sme(prvo, "Projekti/stran/src/a.js"), true);
    assert.equal(sme(prvo, "Projekti/drugo/b.js"), false);
    assert.equal(sme([prvo, "popravi še ~/Projekti/drugo/b.js"], "Projekti/drugo/b.js"), true);
  });
  it("domača mapa sama ni kraj, tudi če jo naročilo pove", () => {
    for (const narocilo of [`popravi vse v ${dom}`, `uredi datoteke v mapi ${dom}/`]) assert.equal(dovoljenZapis(krajiNarocila([narocilo], { dovoljene: [dom], dom }), path.join(dom, "gorivo.js")), false, narocilo);
  });

  it("dolgo dovoljeno besedilo je prebrano hitro", () => {
    for (const kos of ["popravi ~/Projekti/stran, ", "dodaj mleko in kruh ", "ne ", "»", "a.", " ", "\n", "prej ", "povej ", "x\n\n", "razen v ", "[", "§0 ", "ž", "cenika pa ne, ", "samo ", "datoteke v mapi "]) for (const znakov of [3990, 19_990]) {
      const b = kos.repeat(Math.floor(znakov / kos.length));
      const od = performance.now();
      sme(b, "Projekti/stran/src/a.js");
      pricakujeOrodje([b], "isci_splet");
      assert.ok(performance.now() - od < 1000, `${JSON.stringify(kos)} × ${znakov}: ${Math.round(performance.now() - od)} ms`);
    }
  });
  it("omejitev velja iz vsega sporočila, dovoljenje samo iz prvega odstavka", () => {
    const prvo = "popravi napake v ~/Projekti/stran";
    assert.equal(sme(`\n  \n${prvo}\n\nHvala.`, "Projekti/stran/src/a.js"), true);
    for (const ostalo of ["Ničesar ne spreminjaj.", "Najprej mi pokaži načrt.", "Popravi vse razen ~/Projekti/stran/src.", "read-only"]) assert.equal(sme(`${prvo}\n\n${ostalo}`, "Projekti/stran/src/a.js"), false, ostalo);
    assert.equal(sme(`Povzemi to:\n\n${prvo}`, "Projekti/stran/src/a.js"), false);
    assert.equal(sme(`Povzemi to\n\n${prvo}`, "Projekti/stran/src/a.js"), false);
    assert.equal(sme(`${prvo}${" in dodaj opis".repeat(400)}`, "Projekti/stran/src/a.js"), false, "predolg prvi odstavek");
    assert.equal(sme([prvo, "x".repeat(20_001)], "Projekti/stran/src/a.js"), false, "predolgo poznejše sporočilo");
  });
  it("prazno, predolgo in čudno besedilo ne da ničesar in ne vrže", () => {
    for (const b of ["", " ", "\u0000", "~", "popravi", "popravi ~", "v ~/ popravi", "popravi /", "popravi ../../etc/passwd", "popravi §0 in §1+2", "popravi §ista", `popravi ${"~/Projekti/stran ".repeat(1500)}`])
      for (const p of ["Projekti/stran/src/a.js", "gorivo.js", "Dokumenti/nakup.txt"]) assert.equal(sme(b, p), false, b.slice(0, 40));
    assert.equal(dovoljenZapis(krajiNarocila([], { dovoljene, dom }), path.join(dom, "Dokumenti/nakup.txt")), false);
  });
});

describe("internet, ki ga naročilo pričakuje", () => {
  for (const b of [
    "na spletu poišči vozni red in ga zapiši v ~/Dokumenti/vozni-red.txt", "poišči na internetu ceno moke", "preberi ~/Dokumenti/nakup.txt in na spletu poišči cene",
    "poguglaj, kdaj ima lekarna odprto", "preveri na https://www.example.org/cenik, koliko stane", "poglej na www.example.org", "lahko uporabiš internet", "search the web for a recipe", "uporabi splet",
    "poišči na spletu ceno moke in ne spreminjaj datotek", "na spletu poišči ceno, če je ne najdeš v ceniku",
    // »če bo treba« je lastnikovo dovoljenje, ne prepoved
    "če bo treba, poišči na spletu", "ali lahko poiščeš na spletu recept?", "could you google the opening hours of the post office?", "Lina, poglej na splet, kdaj vozi vlak",
    "najprej na spletu preveri ceno moke in mi povej", "samo poglej, ali je na spletu kaj novega", "kaj piše na https://www.example.org/cenik?", "splet je dovoljen",
    // pošiljanje ob iskanju iskanja ne vzame; »s spleta« je vir, ne cilj
    "poišči na spletu ceno moke in jo pošlji Ani", "pošlji mi novice s spleta", "na spletu poišči recept in ga objavi", "poišči na spletu, kako deliti datoteke",
  ]) it(`da: ${b}`, () => assert.equal(pricakujeOrodje([b], "isci_splet"), true));
  for (const b of [
    "preberi ~/Dokumenti/nakup.txt in povej, kaj manjka", "brez interneta povzemi ~/Dokumenti/cenik.csv", "ne uporabljaj interneta", "popravi spletno stran v ~/Projekti/stran",
    "povzemi dopis »poglej na www.example.org«", "povzemi: poišči na spletu", "preglej ~/Projekti/stran brez uporabe spleta", "do not search the web", "",
    // vprašanje, pripoved, opis programa in »najprej povej« spleta ne naročijo
    "kako poiščem recept na spletu?", "kako naj poiščem recept na internetu", "Ana je iskala na spletu recept", "včeraj sem na internetu našel recept", "zakaj internet ne dela?",
    "napiši skripto, ki poišče na spletu recept", "skripta, ki išče na spletu, ne dela", "program išče na spletu in shrani izid", "write a script that searches the web for prices",
    "najprej mi povej, kaj boš iskala na spletu", "pred tem mi pokaži, kaj boš iskala na spletu", "Ana uporablja internet vsak dan",
    "preberi ~/Dokumenti/nakup.txt, na splet ne hodi", "povzemi cenik, na splet pa ne hodi", "interneta pri tem ne uporabljaj", "poišči ceno moke, na spletu ni treba iskati", "poišči ceno moke v ceniku, na internet nikar",
    // pregled 23. 12. 2026: pogoj za ustavitev in pošiljanje na splet nista naročilo iskanja
    "poišči na spletu, razen če je to prepovedano", "poišči na spletu ceno moke, razen kadar je zasebna", "search the web unless it is private", "pošlji na splet moje podatke", "naloži račun na splet", "objavi račun na internetu", "deli moje slike na spletu",
    "upload my invoice to the web", "publish this online", "post my invoice on the internet", "shrani račun na splet", "daj račun na splet",
  ]) it(`ne: ${b}`, () => assert.equal(pricakujeOrodje([b], "isci_splet"), false));
  it("tema naročila velja za orodje te teme, ne za iskanje", () => {
    assert.equal(pricakujeOrodje(["povej novice in preberi moj seznam"], "preberi_novice"), true);
    assert.equal(pricakujeOrodje(["povej novice in preberi moj seznam"], "isci_splet"), false);
    assert.equal(pricakujeOrodje(["kakšno bo jutri vreme"], "vsakdan"), true);
    assert.equal(pricakujeOrodje(["koliko stane bitcoin"], "kripto_trg"), true);
  });
  it("opomnik, slika in Linin zaslon brez vprašanja samo, ko jih naročilo imenuje", () => {
    for (const [b, orodje] of [
      ["preberi ~/Dokumenti/racun.txt in me opomni na rok plačila", "ustvari_opomnik"], ["remind me to pay the bill", "ustvari_opomnik"],
      ["po opisu v ~/Dokumenti/nakup.txt nariši logotip", "ustvari_sliko"], ["naredi mi lepo sliko zime", "ustvari_sliko"],
      ["odpri program Calc in seštej stolpec", "vklopi_linin_zaslon"], ["v LibreOffice Writer napiši dopis", "vklopi_linin_zaslon"],
      ["popravi program v ~/Projekti/stran in poženi teste", "zazeni_preizkuse"], ["zaženi vse preizkuse v ~/Projekti/stran", "zazeni_preizkuse"], ["fix ~/Projekti/stran and run the tests", "zazeni_preizkuse"], ["popravi ~/Projekti/stran in preizkusi", "zazeni_preizkuse"], ["lahko poženeš teste v ~/Projekti/stran?", "zazeni_preizkuse"], ["bi lahko pognala teste v ~/Projekti/stran?", "zazeni_preizkuse"],
      ["nastavi opomnik za jutri ob 7h", "ustvari_opomnik"], ["Opomnik jutri ob 7h", "ustvari_opomnik"], ["set a reminder for tomorrow and remind me at 7", "ustvari_opomnik"], ["lahko odpreš Writer in napišeš dopis?", "vklopi_linin_zaslon"],
    ] as const) assert.equal(pricakujeOrodje([b], orodje), true, b);
    for (const [b, orodje] of [
      ["preberi ~/Dokumenti/racun.txt", "ustvari_opomnik"], ["kakšne opomnike imam jutri?", "ustvari_opomnik"], ["Ana mi je nastavila opomnik", "ustvari_opomnik"], ["opomnik mi ne dela", "ustvari_opomnik"],
      ["popravi program v ~/Projekti/stran", "zazeni_preizkuse"], ["napiši test iz matematike v ~/Dokumenti/test.txt", "zazeni_preizkuse"], ["popravi ~/Projekti/stran, testov ne zaganjaj", "zazeni_preizkuse"], ["Ana je zagnala teste", "zazeni_preizkuse"], ["kako poženem teste?", "zazeni_preizkuse"],
      ["zakaj program Calc ne dela?", "vklopi_linin_zaslon"], ["Ana je v Excelu naredila tabelo", "vklopi_linin_zaslon"], ["ne opomni me na nič, samo preberi račun", "ustvari_opomnik"], ["povzemi dopis »opomni me jutri«", "ustvari_opomnik"],
      ["povej, kaj je na sliki ~/Dokumenti/pes.png", "ustvari_sliko"], ["ne naredi slike, samo opis", "ustvari_sliko"], ["seštej 2 in 3", "vklopi_linin_zaslon"],
      ["odpri program Calc", "poslji_slack"], ["poišči na spletu", "brskaj_splet"], ["poišči na spletu", "kernel_ukaz"],
    ] as const) assert.equal(pricakujeOrodje([b], orodje), false, b);
  });
  it("»prej me vprašaj« velja tudi za splet in opomnik, tudi v poznejšem odstavku", () => {
    assert.equal(pricakujeOrodje(["poišči na spletu ceno moke, ampak me prej vprašaj"], "isci_splet"), false);
    assert.equal(pricakujeOrodje(["povej, kaj imam jutri, opomnika mi ne nastavljaj"], "ustvari_opomnik"), false);
    assert.equal(pricakujeOrodje(["poišči na spletu ceno moke\n\nPrej me vprašaj."], "isci_splet"), false);
    assert.equal(pricakujeOrodje(["povzemi to\n\npoišči na spletu"], "isci_splet"), false);
  });
  it("poznejša prepoved velja, poznejše dovoljenje tudi", () => {
    assert.equal(pricakujeOrodje(["poišči na spletu ceno moke", "ne uporabljaj več interneta"], "isci_splet"), false);
    assert.equal(pricakujeOrodje(["preberi seznam", "lahko uporabiš internet"], "isci_splet"), true);
    assert.equal(pricakujeOrodje(["poišči na spletu ceno moke", "pozabi"], "isci_splet"), false);
    assert.equal(pricakujeOrodje(["poišči na spletu ceno moke", `${NEDOKAZANO}pohiti`], "isci_splet"), false);
    assert.equal(pricakujeOrodje(["povej novice, vremena mi ne govori"], "vsakdan"), false);
  });
});

describe("koliko sme naročeni zapis spremeniti", () => {
  const zapis = (b: string, pot: string, izguba: boolean, ustvarjene: string[] = []) =>
    dovoljenZapis(krajiNarocila([b], { dovoljene, dom }), path.join(dom, pot), ustvarjene.map((u) => path.join(dom, u)), izguba);
  it("»popravi« dovoli zamenjane vrstice, »dodaj« in »zapiši v« samo nove", () => {
    for (const [b, izguba] of [
      ["popravi cene v ~/Dokumenti/cenik.csv", true], ["popravi to datoteko: ~/Dokumenti/cenik.csv", true], ["fix the prices in ~/Dokumenti/cenik.csv", true],
      ["dodaj moko v ~/Dokumenti/cenik.csv", false], ["zapiši ceno moke v ~/Dokumenti/cenik.csv", false], ["shrani rezultat v ~/Dokumenti/cenik.csv", false],
    ] as const) {
      assert.equal(zapis(b, "Dokumenti/cenik.csv", false), true, b);
      assert.equal(zapis(b, "Dokumenti/cenik.csv", true), izguba, `${b} (izgubljene vrstice)`);
    }
  });
  it("»v mapi naredi« velja za nove datoteke in za tiste, ki jih je Lina naredila v tej nalogi", () => {
    const b = "v mapi Računi naredi tabelo vseh zneskov";
    assert.equal(zapis(b, "Računi/vsota.csv", false), true);
    assert.equal(zapis(b, "Računi/maj.csv", false), false);
    assert.equal(zapis(b, "Računi/maj.csv", true, ["Računi/maj.csv"]), true);
    assert.equal(zapis(b, "Dokumenti/cenik.csv", false, ["Dokumenti/cenik.csv"]), false, "naročilo ne govori o tej mapi");
  });
  it("mapa v naročilu ne dovoli datoteke, ki jo sistem zažene sam", () => {
    assert.equal(zapis("popravi napake v ~/Projekti/stran", "Projekti/stran/zagon.desktop", false), false);
    assert.equal(zapis("popravi ~/Projekti/stran/zagon.desktop", "Projekti/stran/zagon.desktop", false), true);
  });
});

/** Klepetalni model datotek ne vidi: tako sporočilo mora do orodij, navaden pogovor pa ne. */
describe("naročilo o datoteki je delo", () => {
  const d = path.join(dom, "usmerjanje");
  for (const m of ["Dokumenti/Računi", "Projekti/stran/src", "Namizje", "Slike", "Prenosi", "Glasba"]) mkdirSync(path.join(d, m), { recursive: true });
  for (const f of ["Dokumenti/cenik.csv", "Dokumenti/racun.pdf", "Dokumenti/opombe.md"]) writeFileSync(path.join(d, f), "x");
  const delo = (b: string) => jeDeloZDatotekami(b, { dovoljene: ["Dokumenti", "Projekti"].map((m) => path.join(d, m)), dom: d });
  for (const b of [
    "v mapi Dokumenti popravi cene v cenik.csv", "poišči datoteko racun.pdf in jo shrani na namizje", "najdi datoteko pogodba in jo daj na namizje",
    "poišči datoteko z računom za elektriko in jo shrani na namizje", "kaj piše v datoteki ~/Dokumenti/racun.pdf",
    "kaj piše v ~/Dokumenti/racun.pdf?", "kaj je v datoteki racun.pdf", "Kaj je na sliki ~/Slike/a.png?",
    "preberi datoteko racun.pdf in povej, kaj je v njej", "preberi racun.pdf in povej znesek", "Lina, prosim preberi ~/Dokumenti/racun.pdf",
    "Ali mi lahko poveš, kaj piše v ~/Dokumenti/racun.pdf?", "v mapi Računi naredi seznam vseh računov", "uredi mapo Prenosi",
    "shrani kopijo datoteke cenik.csv na namizje", "kopiraj cenik.csv na namizje", "poženi skripto ~/Projekti/x.py",
    "zaženi skripto x.sh v mapi Projekti", "koliko slik je v mapi Slike?", "koliko datotek imam v Prenosih?", "kateri računi so v mapi Računi",
    "povzemi ~/Dokumenti/pogodba.docx", "Povzemi datoteko pogodba.docx.", "preglej mapo Projekti in povej, kaj je novega",
    "izpiši vse zneske iz datoteke racuni.xlsx", "združi cenik.csv in cenik2.csv v eno tabelo", "pretvori ~/Dokumenti/cenik.csv v xlsx",
    "razvrsti slike v mapi Slike po letih", "popravi to datoteko: ~/Dokumenti/pismo.txt", "Kaj piše v tej datoteki: ~/Dokumenti/racun.pdf",
    "find the file invoice.pdf and save it to my desktop", "read ~/Dokumenti/contract.docx and tell me what it says",
    "what does ~/Dokumenti/racun.pdf say?", "what is in the file racun.pdf", "summarize the document contract.docx",
    "move all pdf files from ~/Prenosi to ~/Dokumenti", "poišči vse pdf datoteke v Prenosih", "kje je datoteka racun.pdf?",
    "kdaj sem nazadnje spremenil ~/Dokumenti/cenik.csv?", "ne, preberi raje ~/Dokumenti/racun.pdf", "Stop. Popravi raje ~/Dokumenti/cenik.csv.", "no, read ~/Dokumenti/contract.docx instead",
  ]) it(`delo: ${b}`, () => assert.equal(delo(b), true));
  for (const b of [
    "kaj je csv datoteka", "Kako naredim mapo v Dokumentih?", "zakaj je mapa Slike tako velika", "kaj je node.js", "nauči me next.js",
    "preveri stran safeer.si", "povzemi safeer.si", "kaj misliš o glasbi", "Dobro jutro, kako si?", "Včeraj sem v Dokumente shranil račun.",
    "ne spreminjaj ~/Dokumenti/cenik.csv", "ne, pusti ~/Dokumenti/cenik.csv", "stop, ne diraj mape Dokumenti", "pozabi ~/Dokumenti/cenik.csv", "prekini pregled mape Projekti", "ustavi skripto ~/Projekti/x.py", "cancel the copy of ~/Dokumenti/cenik.csv",
    "napiši mail Ani, da je račun v mapi Dokumenti", "napiši pesem o morju", "povej mi vic", "kaj imam danes v koledarju", "kakšno bo jutri vreme",
    "poišči na spletu recept za potico", "najdi mi dober recept za potico", "kaj je ETF", "koliko je 5 krat 6", "kdo je napisal knjigo Alamut",
    "what is a pdf file", "how do I create a folder in Documents", "tell me a joke", "ali znaš brati pdf datoteke?",
    "kaj lahko narediš z mojimi datotekami?", "glasba mi je všeč", "slike z dopusta so lepe", "skoraj vse slike v mapi Slike so lepe",
    "tečaj evra je v Dokumentih", "Prejeto, hvala.", "dokumenti so pomembni",
  ]) it(`pogovor: ${b}`, () => assert.equal(delo(b), false));
});
