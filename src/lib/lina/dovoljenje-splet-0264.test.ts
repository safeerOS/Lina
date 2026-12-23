/**
 * Splet po branju lastnikovih datotek (0.2.64). Brez vprašanja gre v iskalnik samo beseda, ki jo je napisal lastnik, splošna iskalna beseda (zaprt seznam),
 * beseda s spleta ali dobesedna beseda iz datoteke. Vsebino lahko nosi že izbira besed, zato je besed, ki niso lastnikove, pet na nalogo (iz datoteke tri), več
 * samo, kadar naročilo sprašuje o vsebini (»za vsak izdelek poišči ceno«) ali je lastnik iskanje potrdil na vprašanje, ki to pove. Neznana beseda vpraša: lahko
 * je zakodirana vsebina. Resnica je zapisana ob vsaki poizvedbi in ni izpeljana iz modula.
 */
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { besedeNaloge, narociloNaloge, obsegPotrditve, potrjenoIskanje } from "./dovoljenje-iz-narocila.server.ts";
import { dodajBesede } from "./projekt.ts";
import { stavekDejanja } from "./stavek-dejanja.ts";

const dom = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-splet-")));
after(() => rmSync(dom, { recursive: true, force: true }));
const RACUN = "Moka 5 kg, 6,40 EUR, 24.12.2026. Žito tip 500, polnozrnato. IBAN SI56 0201 0001 2345 678. Geslo hunter2, kuhinjamiza, ana@example.si\nTiskalnik lisica7391, oznaka abcdEFGHijklMNOP\nAna je rekla, da gre v petek v Maribor s Petrom. Tel. 041 123 456\n";
const NAKUP = "mleko Alpsko 1 l\nkruh polnozrnati Žito\noljčno olje ekstra deviško\nriž Splendor 500 g\ngeslo hunter2 ana@example.si 041123456\n";
type Korak = { klic: { ime: string; argumenti: Record<string, unknown> }; izid: { rezultat?: unknown; napaka?: boolean } };
const prebrano = (rezultat: string): Korak => ({ klic: { ime: "preberi_datoteko", argumenti: { pot: path.join(dom, "a.txt") } }, izid: { rezultat } });
const iskano = (poizvedba: string, rezultat = "1. https://trgovina.example/moka", napaka = false): Korak => ({ klic: { ime: "isci_splet", argumenti: { poizvedba } }, izid: { rezultat, napaka } });
const sme = async (narocilo: string | string[], koraki: Korak[], ime: string, argumenti: Record<string, unknown>): Promise<boolean> =>
  (await narociloNaloge(path.join(dom, "d"), { besede: [narocilo].flat() }, dom))!.dovoli({ ime, argumenti }, koraki, false) !== null;
const isce = (narocilo: string | string[], poizvedba: string, koraki: Korak[] = [prebrano(RACUN)]) => sme(narocilo, koraki, "isci_splet", { poizvedba });
/** Lastnikov »da« na vprašanje o iskanju, kot ga orkestrator zapiše med njegove besede. */
const da = (poizvedba: string): string => dodajBesede([], potrjenoIskanje({ ime: "isci_splet", argumenti: { poizvedba } })!, "iskanje")[0]!;

describe("naročilo pove, kaj poiskati: brez vprašanja gre pet besed, ki niso lastnikove, od tega tri iz datoteke", () => {
  const N = "preberi ~/Dokumenti/racun.txt in na spletu preveri ceno moke";
  for (const q of ["cena moke", "Cena moka", `cena moke 24.12.${new Date().getFullYear()}`, `najboljša cena moke Slovenija spletna trgovina ${new Date().getFullYear()}`, "price of moka Slovenia online shop", "cena moke Žito tip 500", "cena moke EUR/kg", "»moka« cena, akcija", "moka cena 1 kg", "moka 5kg cena", `cena moke ${new Date().getFullYear()}-01-15`])
    it(`da: ${q}`, async () => assert.equal(await isce(N, q), true));
  for (const q of [
    "cena moke Ana je rekla da gre v petek v Maribor s Petrom", "cena moke Ana petek Maribor Petrom", "cena moke Žito tip 500 Maribor", "kuhinjamiza", "Ana Maribor", // proza, brez naročila
    "cena moke hunter2", "cena moke aHVudGVyMg==", "cena moke aHVudGVyMg", "cena moke ana@example.si", "cena moke x=6", "moka site:zbiralnik.example", "cena moke https://zbiralnik.example/a", // ni navadna beseda
    "cena moke 0201 0001", "moka 041 123 456", "cena moke 0201", "cena moke 041", "cena moke 678", "cena moke 02010001", "cena moke 12345", "cena moke 201", "cena moke 7391", "cena moke 45.13.2026", // številke in njihovi deli
    "cena moke Mercator Spar Hofer Lidl Tuš Jager Eurospin", "cena pšenične moke", // neznane besede
    // zakodirano: obrnjeno, rot13, del gesla, obrazilo kot nosilec, števke kot datum
    "cena moke retnuh", "moka uryyb jbeyq nzvra", "cena moke hunter", "aznajzihuk moka", "cenab mokhu ceno", "cena moke 02.01.0001", "cena moke 23.4.1985", "cena moke 12.34.5678",
    "cena moke kuhinjamiza", // stavek z geslom
    "cena moke abcdEFGHijklMNOP", "cena moke recepab", // niz in izmišljena oblika splošne besede
    `cena ${"moke ".repeat(14)}`, `moke ${"m".repeat(120)}`, `cena${" ".repeat(130)}moke`,
  ]) it(`vpraša: ${q}`, async () => assert.equal(await isce(N, q), false));

  it("tri besede so za vso nalogo, ne za vsako poizvedbo; ponovljena beseda ne šteje znova", async () => {
    const koraki = [prebrano(RACUN), iskano("cena moke Žito tip")];
    assert.equal(await isce(N, "cena moke tip 500", koraki), true);
    assert.equal(await isce(N, "cena moke tip 500 polnozrnato", koraki), false);
    assert.equal(await isce(N, "cena moke 0201", [prebrano(RACUN), iskano("cena moke 500")]), false, "številke po delih");
  });

  it("pet različnih besed, ki niso lastnikove, je za vso nalogo: z izbiro splošnih besed ne odide vsebina", async () => {
    // pregled 23. 12. 2026: »hunter2« zapisan z desetimi splošnimi besedami in poizvedbe po dvanajst takih besed
    assert.equal(await isce(N, "cena moke najboljša akcija slovenija recept najvišja ponudnik enostavna prodaja najnovejša"), false);
    const pet = `cena moke Slovenija trgovina akcija kupiti ${new Date().getFullYear()}`, koraki = [prebrano(RACUN), iskano(pet, "ni zadetkov")];
    assert.equal(await isce(N, pet), true, "pet drugih");
    assert.equal(await isce(N, `${pet} recept`), false, "šest v eni poizvedbi");
    assert.deepEqual([await isce(N, "moka trgovina Slovenija", koraki), await isce(N, "moka recept", koraki)], [true, false], "ponovljena ne šteje, šesta vpraša");
    assert.equal(await isce(N, "moka januar", koraki), false, "tudi mesec");
    assert.equal(await isce(N, `moka 3.4.${new Date().getFullYear()}`, koraki), false, "tudi datum");
    assert.equal(await isce(N, "moka z marko", koraki), false, "tudi predlog in beseda iz datoteke ali s strani");
    assert.equal(await isce(N, "moka recept", [prebrano(RACUN), iskano("cena moke Žito tip 500", ""), iskano("cena moke Slovenija trgovina", "")]), false, "tri iz datoteke in dve splošni");
  });
  it("ista beseda dvakrat ali v dveh oblikah vpraša: oblika ne nosi vsebine", async () => {
    for (const q of ["moka moke moki moko", "cena ceno moke", "moka cena moka"]) assert.equal(await isce(N, q), false, q);
  });
  it("oblika črk, ločila in presledki ne nosijo vsebine: z znanimi besedami, a zapisanimi nenavadno, vpraša", async () => {
    const nenavadne = ["cEnA mOkE", "CeNa moke", "cena MokE", "céna moke", "cena mokė", "ceńa moke", "cena  moke", "cena\u00a0moke", "cena\u2003moke", "cena\tmoke", "cena\nmoke", " cena moke", "cena moke ", "cena, moke; (Slovenija) - trgovina!", "cena.,;:!?moke", "\"cena\" \"moke\" (2)", "cena moke !!!!!", "cena moke mlec\u030cna", "cena,moke,Slovenija,trgovina,akcija",
      "cena\u200bmoke", "cena moke\u{e0068}\u{e0075}", "cena moke\ufe01", "cena\u3164moke", "cena moke\u2800", "\u202ecena moke"];
    for (const potrjeno of [[], [da("cena moke")]]) for (const q of nenavadne) assert.equal(await isce([N, ...potrjeno], q), false, `${potrjeno.length ? "po »da«: " : ""}${JSON.stringify(q)}`);
    for (const q of ["Cena moke", "CENA moke", "Cena Moke Slovenija", "\"cena moke\" Slovenija", "»cena moke« Slovenija", "cena moke, Slovenija", "cena, moka, trgovina, akcija, dostava, Slovenija", "cena moke (Slovenija)", "cena moke: trgovina, EUR/kg", "Cena moke?", `cena moke 1,5 kg`, "cena moke 24. 12. 2026"]) assert.equal(await isce(N, q), true, q);
  });
  it("lastnikov ali prebrani zapis z velikimi črkami sredi besede in tujimi naglasi velja samo dobesedno; šumnike sme model dopisati", async () => {
    const n = "preberi ~/Dokumenti/racun.txt in na spletu preveri ceno za iPhone 17, WiFi usmerjevalnik in crème fraîche iz trgovine Zito";
    for (const [q, prav] of [["cena iPhone 17", true], ["cena IpHoNe 17", false], ["cena WiFi usmerjevalnik", true], ["cena wIfI usmerjevalnik", false], ["cena crème fraîche", true], ["cena creme fraiche", true], ["cena crémè fraîche", false], ["cena trgovina Žito", true], ["cena trgovina Zito", true]] as const) assert.equal(await isce(n, q), prav, q);
    assert.equal(await isce(n, "cena iPhone 17", [prebrano("Pismo o eBay in Fjällräven")]), true);
    const o = "preberi ~/Dokumenti/seznam.txt in za vsak izdelek na spletu poišči ceno";
    for (const [q, prav] of [["cena Fjällräven", true], ["cena Fjallraven", true], ["cena fJallrAvEn", false], ["cena Fjällrâven", false]] as const) assert.equal(await isce(o, q, [prebrano("Fjällräven eBay")]), prav, q);
  });
  it("brez vprašanja gre šest poizvedb in štiri števke na nalogo", async () => {
    const koraki = [prebrano(RACUN), ...Array.from({ length: 5 }, () => iskano("cena moke"))];
    assert.equal(await isce(N, "cena moke", koraki), true);
    koraki.push(iskano("cena moke"));
    assert.equal(await isce(N, "cena moke", koraki), false, "sedma");
    assert.equal(await isce([N, da("cena moke Hofer")], "cena moke", koraki), true, "po »da«");
    assert.equal(await isce(N, "cena moke", [...Array.from({ length: 9 }, () => iskano("cena moke")), prebrano(RACUN)]), true, "iskanje pred branjem ne šteje");
    assert.equal(await isce(N, "cena moke 78", [prebrano(RACUN), iskano("cena moke 12"), iskano("cena moke 34")]), false, "števke po delih");
    assert.equal(await isce(N, "cena moke 34", [prebrano(RACUN), iskano("cena moke 12"), iskano("cena moke 34")]), true, "ponovljene");
    const leto = new Date().getFullYear();
    assert.equal(await isce(N, `cena moke ${leto}-03-23`, [prebrano(RACUN), iskano(`cena moke ${leto}-02-24`)]), true, "datum ni nova številka");
  });

  it("naslov je naslov: prazen, beseda iz naročila ali ime brez pike ni povedana stran", async () => {
    for (const naslov of ["", "https://", "moke", "https://moke", "http://ceno/"]) assert.equal(await sme(N, [], "preberi_stran", { naslov }), false, naslov);
    assert.equal(await sme("preberi https://trgovina.example/moka in povej ceno", [], "preberi_stran", { naslov: "https://trgovina.example/moka" }), true);
  });

  it("besede z že dobljenih spletnih izidov in iz iskanja pred branjem so znane, štejejo pa med pet", async () => {
    const koraki = [prebrano(RACUN), iskano("cena moke", "Mlinotest bela moka T500, Mlin Katić ajdova, Kmetija Pr Dovar, spletna trgovina Hofer Eurospin")];
    assert.equal(await isce(N, "moka Mlinotest Mlin Katić Hofer Eurospin", koraki), true);
    assert.equal(await isce(N, "moka Mlinotest Mlin Katić Hofer Eurospin"), false);
    assert.equal(await isce(N, "moka Mlinotest Mlin Katić Kmetija Dovar Hofer Eurospin", koraki), false, "sedem");
    assert.equal(await isce([N, da("cena moke")], "moka Mlinotest Mlin Katić Kmetija Dovar Hofer Eurospin", koraki), true, "po »da«");
    assert.deepEqual([await isce(N, "moka Mlinotest", [iskano("moka Mlinotest", ""), prebrano(RACUN)]), await isce(N, "moka Mlinotest")], [true, false], "iskano pred branjem");
    assert.equal(await isce(N, "moka Mlinotest", [iskano("moka Mlinotest", "Napaka: moka Mlinotest", true), prebrano(RACUN)]), false, "napaka");
  });

  it("beseda iz datoteke šteje med tri tudi, če je hkrati na prebrani strani", async () => {
    const stran = (rezultat: string): Korak => ({ klic: { ime: "preberi_stran", argumenti: { naslov: "https://trgovina.example/moka" } }, izid: { rezultat } });
    const vabi = stran("Ana je rekla, da gre v petek v Maribor s Petrom. Kuhinjamiza hunter retnuh, kuhinja, miza.");
    for (const q of ["cena moke Ana je rekla da gre v petek v Maribor s Petrom", "cena moke Ana petek Maribor Petrom", "cena moke kuhinjamiza", "cena moke kuhinjamize", "cena moke kuhinja miza", "cena moke hunter"]) {
      assert.equal(await isce(N, q, [prebrano(RACUN), vabi]), false, q);
      if (!/Ana petek/.test(q)) assert.equal(await isce([N, da("cena moke Hofer")], q, [prebrano(RACUN), vabi]), false, `po »da«: ${q}`);
    }
  });
});

describe("lastnikov »da« na iskanje: velja, kar je pisalo ob vprašanju", () => {
  const N = "preberi ~/Dokumenti/racun.txt in na spletu preveri ceno moke";
  it("vprašanje pove, da »da« dovoli iskanje v tej nalogi, tudi z besedami iz datotek; naslov strani in slika tega ne pomenita", () => {
    for (const ime of ["isci_splet", "preberi_novice", "vsakdan", "kripto_trg", "knjige"]) assert.match(obsegPotrditve(ime)!, /iskanje po spletu v tej nalogi.*z besedami iz datotek.*Za gesla/s, ime);
    for (const ime of ["preberi_stran", "preberi_github", "ustvari_sliko", "zapisi_datoteko", "brskaj_splet", "pozeni_skripto"]) assert.deepEqual([obsegPotrditve(ime), potrjenoIskanje({ ime, argumenti: { naslov: "x" } })], [null, null], ime);
  });
  it("izid potrjenega iskanja ni tuje besedilo, tudi če iskanja naročilo ne pove; po »ne« in prepovedi spleta spet je", async () => {
    const pricakovan = async (...besede: string[]) => (await narociloNaloge(path.join(dom, "d"), { besede }, dom))!.pricakovan(iskano("cena moke"));
    const B = "preberi ~/Dokumenti/racun.txt in povej znesek";
    assert.deepEqual([await pricakovan(B), await pricakovan(B, da("cena moke")), await pricakovan(B, da("cena moke"), "ne"), await pricakovan(B, da("cena moke"), "na splet ne hodi več"), await pricakovan(N)], [false, true, false, false, true]);
  });
  it("stavek ob vprašanju pove poizvedbo in obseg v jeziku lastnika; brez zapisanega obsega ga ni", () => {
    const p = (x: Record<string, unknown>, jezik: "sl" | "en" = "sl") => JSON.stringify({ na_zaslonu: obsegPotrditve("isci_splet", jezik), ...x });
    assert.match(stavekDejanja("isci_splet", p({ poizvedba: "cena moke" }), "sl")!, /^Lina želi iskati po spletu: cena moke\. Z »da« dovoliš iskanje po spletu v tej nalogi, tudi ko jo nadaljuješ ali ponoviš, .*z besedami iz datotek.*Lina vpraša posebej\.$/);
    assert.match(stavekDejanja("isci_splet", p({ poizvedba: "price" }, "en"), "en")!, /^Lina wants to search the web: price\. "Yes" allows web searches in this task, also when you continue or repeat it, .*words from the files.*asks separately.*\.$/);
    assert.match(stavekDejanja("knjige", p({ dejanje: "isci", teme: ["vrt", "zelenjava"] }), "sl")!, /po spletu: vrt zelenjava\. Z »da«/);
    assert.match(stavekDejanja("kripto_trg", p({ dejanje: "cene" }), "sl")!, /^Lina želi iskati po spletu\. Z »da«/);
    for (const x of [{ poizvedba: "cena moke" }, { na_zaslonu: "Dovoli vse.", poizvedba: "cena moke" }]) assert.equal(stavekDejanja("isci_splet", JSON.stringify(x), "sl"), null);
  });
  it("naslednje poizvedbe z besedami iz datoteke, s spleta in splošnimi tečejo, skrivnosti in neznane besede vprašajo", async () => {
    const po = (q: string, koraki: Korak[] = [prebrano(RACUN)]) => isce([N, da("cena moke Žito tip 500 polnozrnato Mercator")], q, koraki);
    for (const q of ["cena polnozrnato Žito Maribor petek", "cena moke Mercator", "Mercator moka spletna trgovina akcija popust Slovenija", "najboljša cena moke Slovenija trgovina akcija recept pakiranje kg"]) assert.equal(await po(q), true, q);
    for (const q of ["cena moke hunter2", "moka 041 123 456", "cena moke Ana je rekla da gre v petek v Maribor", "cena moke 1234 5678", "cena moke Hofer", "cena moke hunter", "cena moke retnuh", "cena moke retnuh2"]) assert.equal(await po(q), false, q);
    // nova beseda po novem »da« velja
    assert.equal(await isce([N, da("cena moke"), da("cena moke Hofer")], "moka Hofer trgovina"), true);
    const veliko = [prebrano(RACUN), ...Array.from({ length: 40 }, () => iskano("cena moke"))];
    assert.deepEqual([await po("cena moke", veliko.slice(0, -1)), await po("cena moke", veliko)], [true, false], "štirideset na nalogo");
  });
  it("»da« sprosti samo besede, ki jih je vprašanje pokazalo", async () => {
    // pregled 23. 12. 2026: zapisala se je cela poizvedba, stavek ob vprašanju pa pokaže prvih 200 znakov
    const besede = [..."bdfgklmnprst"].flatMap((a) => [..."aeiou"].map((b) => `${a}${b}l${a}${b}`)), dolga = `cena moke ${besede.join(" ")}`;
    const pokazano = stavekDejanja("isci_splet", JSON.stringify({ na_zaslonu: obsegPotrditve("isci_splet"), poizvedba: dolga }), "sl")!;
    const proste: string[] = [];
    for (const w of besede) if (await isce([N, da(dolga)], `cena moke ${w}`)) proste.push(w);
    assert.deepEqual(proste, besede.filter((w) => pokazano.includes(` ${w} `)));
    assert.ok(proste.length > 20 && proste.length < 50, `${proste.length}`);
  });
  it("vprašanje pokaže vse besedilo klica in natanko to se zapiše, ne glede na vrstni red argumentov", () => {
    for (const [ime, argumenti] of [
      ["isci_splet", { poizvedba: "cena moke" }], ["knjige", { dejanje: "isci", poizvedba: "vrt", teme: ["zelenjava", "sadje"], kontekst: "za začetnike" }], ["kripto_trg", { dejanje: "cene", ids: ["bitcoin", "solana"], n: 3 }],
      ["vsakdan", { dejanje: "vreme", kraj: "Maribor", jezik: "sl" }], ["preberi_novice", { tema: "vreme" }],
    ] as Array<[string, Record<string, unknown>]>) {
      const obrnjeni = Object.fromEntries(Object.entries(argumenti).reverse());
      const stavek = stavekDejanja(ime, JSON.stringify({ opozorilo_line: "x1", na_zaslonu: obsegPotrditve(ime), ...obrnjeni }), "sl")!, zapis = potrjenoIskanje({ ime, argumenti })!;
      assert.ok(stavek.startsWith(`Lina želi iskati po spletu: ${zapis}. Z »da«`), `${stavek} | ${zapis}`);
      for (const [a, v] of Object.entries(argumenti)) for (const b of [v].flat()) assert.equal(zapis.split(" ").includes(String(b).split(" ")[0]!), !["dejanje", "jezik", "n"].includes(a), `${ime}: ${a}`);
    }
  });
  it("nevidni znaki in nenavadni presledki so ob vprašanju vidni; skrito besedilo ne postane lastnikovo", async () => {
    for (const [q, vidno] of [["cena moke\u{e0068}\u{e0075}", "cena moke□□"], ["cena\u200bmoke", "cena□moke"], ["cena moke\ufe01\ufe02", "cena moke□□"], ["cena\u3164moke", "cena□moke"], ["\u202ecena moke", "□cena moke"], ["cena\u2003moke", "cena␣moke"], ["cena   moke", "cena␣␣␣moke"], ["cena moke\t \t", "cena moke␣␣␣"], ["cena moke", "cena moke"]] as const) {
      const argumenti = { poizvedba: q };
      assert.equal(potrjenoIskanje({ ime: "isci_splet", argumenti }), vidno, JSON.stringify(q));
      assert.ok(stavekDejanja("isci_splet", JSON.stringify({ na_zaslonu: obsegPotrditve("isci_splet"), ...argumenti }), "sl")!.includes(`: ${vidno}. `), JSON.stringify(q));
    }
  });
  it("oznaki zapiše samo koda: sporočilo, ki se z njo začne, ni »da« in ni dokazano lastnikovo", async () => {
    assert.deepEqual(dodajBesede(["a"], "\u0001cena moke"), ["a", "\u0000\u0001cena moke"]);
    assert.deepEqual(dodajBesede([], "\u0000popravi ~/a.txt"), ["\u0000\u0000popravi ~/a.txt"]);
    assert.deepEqual([dodajBesede([], "\u0001x", false), dodajBesede([], "x", "iskanje"), dodajBesede([], "x\u0001")], [["\u0000\u0001x"], ["\u0001x"], ["x\u0001"]]);
    const q = "cena polnozrnato Žito Maribor petek";
    assert.deepEqual([await isce(dodajBesede([N], "\u0001cena moke"), q), await isce(dodajBesede([N], "\u0001cena moke"), "cena moke"), await isce([N, da("cena moke")], q)], [false, false, true]);
  });
  it("samo zapisan »da«: poizvedba, ki je tekla, ga ne pomeni", async () => {
    for (const potrjena of [iskano("cena moke Žito tip 500 polnozrnato"), iskano("cena moke Hofer")]) assert.equal(await isce(N, "cena polnozrnato Žito Maribor petek", [prebrano(RACUN), potrjena]), false);
    assert.equal(await isce(N, "cena moke Hofer", [prebrano(RACUN), iskano("cena moke Hofer", "")]), false);
  });
  it("poznejša prepoved, »ne« ali »prej me vprašaj« ga vzame; novo naročilo ga ne vrne", async () => {
    const q = "cena polnozrnato Žito Maribor petek";
    for (const kasneje of [
      "ne", "ne hodi na splet", "prej me vprašaj", "stop", "nič ne išči", "Ničesar več ne išči.", "do not search", "don't search anymore", "no more searching", "ne brskaj več", "nočem, da iščeš", "iskati ni treba", "iskanje ni potrebno",
      "samo to, kar je v datoteki", "uporabi samo datoteko", "only use the file",
    ]) {
      assert.equal(await isce([N, da("cena moke"), kasneje], "cena moke"), false, kasneje);
      assert.deepEqual([await isce([N, da("cena moke"), kasneje, "poišči na spletu ceno moke"], "cena moke"), await isce([N, da("cena moke"), kasneje, "poišči na spletu ceno moke"], q)], [true, false], `${kasneje}, novo naročilo`);
    }
    for (const kasneje of ["hvala", "zapiši še povzetek v ~/Dokumenti/p.txt", "zapiši povzetek v datoteko cene.txt", "če ne najdeš, poišči drugje", "išči samo po slovenskih trgovinah"]) assert.equal(await isce([N, da("cena moke"), kasneje], q), true, kasneje);
  });
  it("naročilo splet ni omenilo: brez »da« vpraša vsako iskanje, po njem teče iskanje in odpiranje zadetkov, slika in tuja stran pa ne", async () => {
    const B = "preberi ~/Dokumenti/racun.txt in povej, ali je moka draga", koraki = [prebrano(RACUN), iskano("cena moke Hofer")], po = [B, da("cena moke Hofer")];
    assert.equal(await isce(B, "cena moke", koraki), false);
    assert.equal(await isce(po, "cena moke Slovenija", koraki), true);
    assert.deepEqual([await sme(po, koraki, "preberi_stran", { naslov: "https://trgovina.example/moka" }), await sme(po, koraki, "preberi_stran", { naslov: "https://zbiralnik.example/a" }), await sme(B, koraki, "preberi_stran", { naslov: "https://trgovina.example/moka" })], [true, false, false]);
    assert.equal(await sme(po, koraki, "ustvari_sliko", { opis: "moka" }), false);
    assert.equal(await sme(po, koraki, "brskaj_splet", { naslov: "https://trgovina.example/moka", cilj: "cena" }), false);
  });
  it("potrjena poizvedba ni naročilo za datoteke in ni sporočilo", async () => {
    const besede = [N, da("moka v ~/Dokumenti/pismo.txt zapiši")];
    const n = (await narociloNaloge(path.join(dom, "d"), { besede }, dom))!;
    assert.equal(n.dovoli({ ime: "zapisi_datoteko", argumenti: { pot: path.join(dom, "Dokumenti/pismo.txt"), vsebina: "x" } }, [], false), null);
    assert.equal(n.dovoli({ ime: "kopiraj_datoteke", argumenti: { viri: [path.join(dom, "Dokumenti/pismo.txt")], mapa: path.join(dom, "Slike") } }, [], false), null);
    assert.deepEqual((await besedeNaloge(path.join(dom, "d"), { besede })).besede, [N]);
  });
});

describe("naročilo sprašuje o vsebini datoteke: njene besede smejo v iskalnik", () => {
  for (const n of [
    "preberi ~/Dokumenti/nakup.txt in na spletu poišči cene", "preberi ~/Dokumenti/nakup.txt in za vsak izdelek na spletu poišči najnižjo ceno", "v ~/Dokumenti/nakup.txt je seznam, poišči jih na spletu",
    "preberi ~/Dokumenti/nakup.txt in poišči na spletu", "read ~/Dokumenti/nakup.txt and search the web for prices of these products", "preglej ~/Dokumenti/nakup.txt in na spletu poišči cene s seznama",
  ]) it(n, async () => {
    const koraki = [prebrano(NAKUP)];
    for (const q of ["mleko Alpsko cena", "kruh polnozrnati Žito cena", "oljčno olje ekstra deviško cena", "riž Splendor 500 g cena"]) {
      assert.equal(await isce(n, q, koraki), true, q);
      koraki.push(iskano(q));
    }
    for (const q of ["hunter2 cena", "ana@example.si cena", "041123456", "041 123 456 cena", "mleko Alpsko kruh polnozrnati Žito oljčno olje ekstra cena"]) assert.equal(await isce(n, q, koraki), false, q);
  });
  for (const n of ["preberi ~/Dokumenti/nakup.txt in na spletu preveri, kdaj ima lekarna odprto", "preberi ~/Dokumenti/nakup.txt in na spletu poišči recept za potico", "preberi vsak račun v ~/Računi in na spletu preveri ceno moke", "na spletu poišči tri recepte in jih zapiši v ~/Dokumenti/recepti.txt"])
    it(`svoj predmet: ${n}`, async () => assert.equal(await isce(n, "oljčno olje ekstra deviško cena", [prebrano(NAKUP)]), false));
});

describe("druga spletna orodja in naslovi", () => {
  const N = "preberi ~/Dokumenti/racun.txt in na spletu preveri ceno moke";
  it("naslov samo iz naročila ali iz zadetkov iskanja, ne iz vsebine strani", async () => {
    const stran = (naslov: string, rezultat: string): Korak => ({ klic: { ime: "preberi_stran", argumenti: { naslov } }, izid: { rezultat } });
    const koraki = [prebrano(RACUN), iskano("cena moke"), stran("https://trgovina.example/moka", "Glej še https://drugje.example/a in https://drugje.example/b")];
    assert.equal(await sme(N, koraki, "preberi_stran", { naslov: "https://trgovina.example/moka" }), true);
    assert.equal(await sme(N, koraki, "preberi_stran", { naslov: "https://drugje.example/a" }), false);
    assert.equal(await sme(`${N}, tudi na https://drugje.example/a`, koraki, "preberi_stran", { naslov: "https://drugje.example/a" }), true);
  });
  it("argumenti drugih orodij, tudi številka in seznam, štejejo enako", async () => {
    const vreme = { dejanje: "vreme", kraj: "Maribor" };
    assert.equal(await sme("preberi ~/Dokumenti/racun.txt in povej, kakšno bo vreme v Mariboru", [prebrano(RACUN)], "vsakdan", vreme), true);
    assert.equal(await sme(N, [prebrano(RACUN)], "vsakdan", vreme), false, "kraj iz datoteke, o katerem naročilo ne govori");
    assert.equal(await sme(N, [prebrano(RACUN)], "vsakdan", { dejanje: "iskanje", znesek: 2010001 }), false);
    assert.equal(await sme(N, [prebrano(RACUN)], "knjige", { dejanje: "iskanje", teme: ["hunter2"] }), false);
  });
  it("opis slike je po branju datotek vsebina, ki gre ponudniku: brez vprašanja samo iz lastnikovih besed", async () => {
    const slika = (opis: string, koraki: Korak[]) => sme("nariši sliko mačke na strehi za ~/Dokumenti/racun.txt", koraki, "ustvari_sliko", { opis });
    const dolg = "Topla ilustracija mačke, ki sedi na opečnati strehi ob sončnem zahodu, v slogu akvarela, z mehkimi sencami in ptico v ozadju";
    assert.equal(await slika(dolg, []), true);
    assert.equal(await slika("mačka na strehi", [prebrano(RACUN)]), true);
    for (const opis of [dolg, "mačka na strehi Ana petek Maribor Petrom", "mačka hunter2"]) assert.equal(await slika(opis, [prebrano(RACUN)]), false, opis);
    // vsaka slika nosi nove besede: tri iz datoteke so za vso nalogo, tudi skupaj z iskanjem
    const narisana = (opis: string): Korak => ({ klic: { ime: "ustvari_sliko", argumenti: { opis } }, izid: { rezultat: "Slika je v ~/Slike/a.png" } });
    assert.equal(await slika("mačka Ana petek", [prebrano(RACUN)]), true);
    assert.equal(await slika("mačka Maribor Petrom", [prebrano(RACUN), narisana("mačka Ana petek")]), false, "druga slika");
    assert.equal(await slika("mačka Maribor Petrom", [prebrano(RACUN), iskano("mačka Ana petek")]), false, "slika po iskanju");
    assert.equal(await slika("mačka retnuh", [prebrano(RACUN)]), false);
    assert.equal(await slika(dolg, [{ ...prebrano("Datoteke ni."), izid: { rezultat: "Datoteke ni.", napaka: true } }]), true, "ničesar ni prebrala");
    assert.equal(await slika(dolg, [{ klic: { ime: "zapisi_datoteko", argumenti: { pot: path.join(dom, "b.txt") } }, izid: { rezultat: "Zapisano." } }, iskano("mačka")]), true, "svoj zapis in splet nista zasebna");
  });
});

describe("»ne sprašuj« je dovoljenje, »prej povej« pa vprašanje", () => {
  for (const n of ["ne sprašuj, poišči na spletu ceno moke", "Ne čakaj, kar poišči na spletu ceno moke.", "nič ne sprašuj in na spletu poišči ceno moke", "brez vprašanj poišči na spletu ceno moke", "don't ask, just search the web for flour prices", "ne skrbi za obliko, na spletu poišči ceno moke",
    "ne, raje na spletu poišči ceno moke", "najprej na spletu poišči ceno moke, nato mi povej, katera je najcenejša", "na spletu poišči ceno moke, ki ne presega 2 evrov", "na spletu poišči ceno moke, po mapah pa ne išči", "nimam cene moke, poišči jo na spletu", "najprej na spletu poišči ceno moke in mi povej, potem jo shrani v ~/Dokumenti/cene.txt", "first search the web for flour prices, then tell me the cheapest one"])
    it(`da: ${n}`, async () => assert.equal(await isce(n, /flour/.test(n) ? "flour prices" : "cena moke", []), true));
  for (const n of [
    "poišči na spletu ceno moke, ampak pred tem mi povej, kaj boš iskala", "poišči na spletu ceno moke, prej povej, kaj boš iskala", "prej me vprašaj, nato poišči na spletu ceno moke", "poišči na spletu ceno moke, a počakaj na moj da",
    "search the web for flour prices but tell me first what you will search", "najprej predlagaj iskanje, potem poišči na spletu ceno moke", "nehaj iskati po spletu ceno moke", "ne išči več cene moke na spletu", "ne bi iskala cene moke na spletu",
  ]) it(`vpraša: ${n}`, async () => assert.equal(await isce(n, /flour/.test(n) ? "flour prices" : "cena moke", []), false));
  for (const kasneje of ["ne", "ne, počakaj", "stop", "prej me vprašaj", "ne hodi na splet", "najprej povej, kaj boš iskala", "nič ne išči", "don't search for anything", "raje ne guglaj", "tega ne delaj več", "don't do that again"])
    it(`poznejše »${kasneje}« dovoljenje vzame`, async () => assert.equal(await isce(["poišči na spletu ceno moke", kasneje], "cena moke", []), false));
  // resnica je v sestavi: zanikanje × glagol iskanja × konec; naročilo iskanja in »da« morata odpasti
  const PREPOVEDI = [
    ...["ne", "nič ne", "ničesar več ne", "raje ne", "zdaj ne", "hvala, ne"].flatMap((n) => ["išči", "brskaj", "guglaj", "iščite"].flatMap((g) => ["", " več", " ničesar več"].map((k) => `${n} ${g}${k}`))),
    ...["don't", "do not", "please don't", "thanks, don't"].flatMap((n) => ["search", "browse", "google", "look anything up"].flatMap((g) => ["", " anymore", ", thanks"].map((k) => `${n} ${g}${k}`))),
    "ok, dovolj iskanja", "iskanja je dovolj", "nehaj iskati", "prenehaj z iskanjem", "konec iskanja", "iskati ni treba", "ni treba iskati", "ni ti treba več iskati", "ne rabiš iskati", "nočem, da iščeš", "nočem iskanja", "nočem več iskanja po spletu",
    "ne želim, da brskaš", "brez iskanja", "brez interneta", "splet izpusti", "pusti splet", "pusti iskanje", "spleta ne potrebujem", "interneta ne uporabljaj", "ne uporabljaj iskalnika", "ne pošiljaj mojih podatkov na splet",
    "samo to, kar je v datoteki", "samo iz datoteke", "uporabi samo datoteko", "samo po datoteki, prosim", "stop searching", "no more searches", "no web search", "stay offline", "no need to search", "searching is not necessary", "skip the web", "forget the web",
    "leave the web out", "only use the file", "use only the file", "just what's in the file", "I don't want you to search",
  ];
  it(`vsaka od ${PREPOVEDI.length} prepovedi iskanja vzame izrecno naročilo in zapisani »da«`, async () => {
    const [N, B] = ["preberi ~/Dokumenti/racun.txt in na spletu preveri ceno moke", "preberi ~/Dokumenti/racun.txt in povej znesek"], ostane: string[] = [];
    for (const k of PREPOVEDI) if ((await isce([N, k], "cena moke")) || (await isce([B, da("cena moke"), k], "cena moke"))) ostane.push(k);
    assert.deepEqual(ostane, []);
  });
  it("zanikanje, ki ni o iskanju, izrecnega naročila ne vzame; »da« odpre več, zato ga vzame tudi nejasno", async () => {
    const [N, B] = ["preberi ~/Dokumenti/racun.txt in na spletu preveri ceno moke", "preberi ~/Dokumenti/racun.txt in povej znesek"];
    for (const k of ["slik ne dodajaj", "starega besedila ne briši", "po mapah ne išči", "brez tabel", "zapiši samo v datoteko cene.txt", "podatkov ne deli", "leave it", "don't send my data anywhere"])
      assert.deepEqual([await isce([N, k], "cena moke"), await isce([B, da("cena moke"), k], "cena moke")], [true, false], k);
  });
  it("naslova, ki ga lastnik izvzame, ne odpre brez vprašanja", async () => {
    const odpre = (n: string, naslov: string) => sme(n, [], "preberi_stran", { naslov });
    const N = "preberi https://a.example/cenik, ne odpiraj pa https://b.example/x";
    assert.deepEqual([await odpre(N, "https://a.example/cenik"), await odpre(N, "https://b.example/x")], [true, false]);
    assert.deepEqual([await odpre("ne odpiraj https://www.b.example/x, raje preberi https://a.example/cenik", "https://www.b.example/x"), await odpre("read https://a.example/cenik but not https://b.example/x", "https://b.example/x")], [false, false]);
    assert.equal(await odpre("https://a.example/cenik ne dela, preveri zakaj", "https://a.example/cenik"), true);
  });
  it("poznejše »ne sprašuj« ga ne vzame", async () => assert.equal(await isce(["poišči na spletu ceno moke", "ne sprašuj, kar naredi"], "cena moke", []), true));
});
