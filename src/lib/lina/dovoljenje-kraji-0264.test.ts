/**
 * Lastnik 22. 12. 2026: »zunaj te mape lahko, kadar uporabnik izrecno dovoli«. Mapa ali datoteka, ki jo pove v naročilu, je za to nalogo dovoljena, tudi
 * če ni na njegovem seznamu; vse drugo ostane zaprto. Resnica je zapisana ob vsakem naročilu.
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { kanonicno, zapisanePoti } from "./delovna-mapa.server.ts";
import { dovoljenZapis, krajiNaloge, krajiNarocila, mejeNaloge, zapisZunajMap, zNarocilom, type KrajiNaloge } from "./dovoljenje-iz-narocila.server.ts";
import { znotrajPoti } from "./pot-znotraj.ts";
import { NEDOKAZANO } from "./projekt.ts";
import { pripraviHitriZagon } from "./hiter-zagon-orkestratorja.server.ts";

const koren = realpathSync(mkdtempSync(path.join(tmpdir(), "lina-kraji-")));
after(() => rmSync(koren, { recursive: true, force: true }));
const [dom, podatki] = [path.join(koren, "h"), path.join(koren, "h", "Lina podatki")];
for (const m of ["Dokumenti", "Namizje/zasebno", "Prenosi/.skrito", "Prenosi/zasebno", "Projekti/stran/src", "Slike", "Zaupno/pod", "Lina podatki", ".ssh"]) mkdirSync(path.join(dom, m), { recursive: true });
for (const f of ["Dokumenti/a.txt", "Namizje/star.pdf", "Prenosi/racun.pdf", "Prenosi/cenik.csv", "Prenosi/.skrito/y", "Prenosi/zasebno/x.txt", "Projekti/stran/src/a.js", "Projekti/stran/src/b.js", "Slike/a.jpg", "Zaupno/pod/z.txt", ".ssh/id_rsa", "pismo.txt"]) writeFileSync(path.join(dom, f), "x\n");
symlinkSync(path.join(dom, "Zaupno"), path.join(dom, "Projekti/stran/ven"));
const v = (p: string) => (path.isAbsolute(p) ? p : path.join(dom, p));

type Moznosti = { seznam?: string[]; najdene?: string[]; razlog?: string };
const kraji = (besede: string | string[], o: Moznosti = {}) =>
  zNarocilom(async () => ({ besede: [besede].flat(), najdene: o.najdene?.map(v) }), () => krajiNaloge(podatki, { dovoljene: (o.seznam ?? []).map(v), podatki, prepovedane: [v("Zaupno")], ...(o.razlog ? { razlog: o.razlog } : {}) }, dom));
/** Enako kot dovoljenaPot v orodjih: zapisana in prava pot v kraju, nobena v zaprtem ali prepovedanem. */
const sme = (k: KrajiNaloge | null, nacin: "beri" | "pisi", pot: string): boolean => {
  const v = (kje: string[], p: string) => kje.some((x) => znotrajPoti(x, p, true));
  return !!k && [pot, kanonicno(pot)].every((p) => v(k.povedani, p) && !v([...k[nacin === "beri" ? "neBeri" : "nePisi"], path.join(dom, "Zaupno")], p));
};

/** [naročilo, odprto (branje in zapis, ta vsaj z vprašanjem), zaprto]; samoBere: naročilo izvzame samo spreminjanje */
type Vrsta = [narocilo: string | string[], odprto: string[], zaprto: string[], o?: Moznosti & { samoBere?: string }];
const TABELA: Vrsta[] = [
  ["poišči datoteko racun.pdf in jo shrani na namizje", ["Namizje/star.pdf", "Namizje/racun.pdf"], ["Prenosi/racun.pdf", "Slike/a.jpg"]],
  ["poišči datoteko racun.pdf in jo shrani na namizje", ["Prenosi/racun.pdf", "Namizje/racun.pdf"], ["Prenosi/cenik.csv"], { najdene: ["Prenosi/racun.pdf"] }],
  ["poišči cenik.csv in popravi ceno kruha na 2,10", ["Prenosi/cenik.csv"], ["Prenosi/racun.pdf"], { najdene: ["Prenosi/cenik.csv"] }],
  ["preglej ~/Prenosi in povej, kaj je novega", ["Prenosi", "Prenosi/racun.pdf"], ["Slike/a.jpg", "pismo.txt"]],
  ["preglej ~/Prenosi brez spreminjanja", ["Prenosi/racun.pdf"], ["Slike/a.jpg"]],
  ["popravi ~/Projekti/stran/src/a.js", ["Projekti/stran/src/a.js"], ["Projekti/stran/src/b.js"]],
  ["v ~/Namizje naredi seznam vseh datotek iz ~/Prenosi", ["Namizje/seznam.txt", "Prenosi/racun.pdf"], ["Slike/a.jpg"]],
  ["na namizju naredi mapo Izlet", ["Namizje/Izlet/a.txt"], ["Prenosi/x"]],
  ["ustvari mapo ~/Projekti/nova in v njej seznam.txt", ["Projekti/nova/seznam.txt"], ["Projekti/stran/src/a.js"]],
  ["uredi ~/Projekti/stran, prej me vprašaj", ["Projekti/stran/src/a.js"], ["Slike/a.jpg"]],
  ["račun je v ~/Prenosi, povej mi znesek", ["Prenosi/racun.pdf"], ["Slike/a.jpg"]],
  ["Cenik je v ~/Prenosi/cenik.csv. Popravi ceno kruha.", ["Prenosi/cenik.csv"], ["Prenosi/racun.pdf"]],
  ["preglej ~/Projekti/stran, nič ne spreminjaj, poročilo shrani na namizje", ["Projekti/stran/src/a.js", "Namizje/porocilo.md"], ["Slike/a.jpg"]],
  ["koliko slik je v mapi Slike?", ["Slike/a.jpg"], ["Prenosi/racun.pdf"]],
  ["v Prenosih", ["Prenosi/racun.pdf"], ["Slike/a.jpg"]],
  ["kopiraj ~/Prenosi/racun.pdf na namizje", ["Prenosi/racun.pdf", "Namizje/racun.pdf"], ["Prenosi/cenik.csv"]],
  ["premakni slike iz ~/Prenosi v ~/Slike", ["Prenosi/racun.pdf", "Slike/b.jpg"], ["Namizje/star.pdf"]],
  ["preberi ~/pismo.txt in ga povzemi", ["pismo.txt"], ["pismo2.txt", "Prenosi/racun.pdf"]],
  ["save the summary to ~/Namizje/povzetek.txt", ["Namizje/povzetek.txt"], ["Namizje/star.pdf"]],
  // kraj v navedenem besedilu ni naročen, tudi če se navedek začne z njim ali ga pove z imenom; v narekovajih sama pot pa je
  ["preberi ~/Dokumenti/a.txt in povej, ali v njem piše \"~/Slike poglej takoj\"", ["Dokumenti/a.txt"], ["Slike/a.jpg"]],
  ["preberi ~/Dokumenti/a.txt in povej, ali v njem piše »poglej v mapo Slike«", ["Dokumenti/a.txt"], ["Slike/a.jpg"]],
  ["poglej v mapo »Slike so lepe« in povej, kaj je v njej", [], ["Slike/a.jpg"]],
  ["preberi \"~/Dokumenti/a.txt\" in poglej v mapo »Slike«", ["Dokumenti/a.txt", "Slike/a.jpg"], ["Prenosi/racun.pdf"]],
  // prepoved spreminjanja vzame zapis brez vprašanja (dovoljenZapis), kraj pa ostane
  [["uredi ~/Projekti/stran", "nič več ne spreminjaj"], ["Projekti/stran/src/a.js"], ["Slike/a.jpg"]],
  [["uredi ~/Projekti/stran", "naslov pusti tak, kot je"], ["Projekti/stran/src/a.js"], []],
  [["uredi ~/Projekti/stran", "ne"], ["Projekti/stran/src/a.js"], []],
  // »v ~/Slike pa ne hodi« kraja ne odpre: poznejše naročilo za eno sliko odpre samo njo
  [["popravi ~/Prenosi/cenik.csv, v ~/Slike pa ne hodi", "obreži še ~/Slike/a.jpg"], ["Slike/a.jpg", "Prenosi/cenik.csv"], ["Slike/b.jpg"]],
  // izjema ob prepovedi: Lina za kraj vpraša, ne zavrne
  ["v ~/Prenosi ne spreminjaj ničesar, le cenik popravi", ["Prenosi/cenik.csv"], ["Slike/a.jpg"]],
  // prepoved sprememb ob edinem povedanem kraju branja ne vzame, zapis tam pa je zaprt
  ["ničesar ne spreminjaj v ~/Slike, samo preglej", [], ["Prenosi/racun.pdf"], { samoBere: "Slike/a.jpg" }],
  ["v ~/Slike ničesar ne spreminjaj, samo povej, koliko slik je v njej", [], ["Prenosi/racun.pdf"], { samoBere: "Slike/a.jpg" }],
  ["ne spreminjaj ničesar v ~/Slike in povej, katera slika je največja", [], ["Prenosi/racun.pdf"], { samoBere: "Slike/a.jpg" }],
  ["ne spreminjaj ~/Dokumenti/a.txt, samo povej, kaj piše v njej", [], ["Prenosi/racun.pdf"], { samoBere: "Dokumenti/a.txt" }],
  ["don't change anything in ~/Slike, just tell me what's in there", [], ["Prenosi/racun.pdf"], { samoBere: "Slike/a.jpg" }],
  [["ne odpiraj ~/Slike", "v ~/Slike ničesar ne spreminjaj, samo povej, koliko slik je"], [], ["Prenosi/racun.pdf"], { samoBere: "Slike/a.jpg" }],
  ["v ~/Slike ničesar ne spreminjaj", [], ["Slike/a.jpg"]],
  ["ne odpiraj ~/Slike, samo povej, kaj misliš", [], ["Slike/a.jpg"]],
  ["popravi vse razen ~/Slike", [], ["Slike/a.jpg"]],
  ["ne dotikaj se ~/Slike in povej, koliko je ura", [], ["Slike/a.jpg"]],
  // »ne dela« in »ne najdem« nista prepoved branja
  ["ugotovi, zakaj ~/Projekti/stran ne dela", ["Projekti/stran/src/a.js"], []],
  ["popravi ~/Projekti/stran, ker gumb ne dela", ["Projekti/stran/src/a.js"], []],
  ["v ~/Prenosi ne najdem računa, poišči ga", ["Prenosi/racun.pdf"], []],
  ["fix ~/Projekti/stran because it does not work", ["Projekti/stran/src/a.js"], []],
  // kar naročilo zapre, je zaprto, dokler ga lastnik spet ne pove
  ["preglej ~/Prenosi razen ~/Prenosi/zasebno", ["Prenosi/racun.pdf"], ["Prenosi/zasebno/x.txt"]],
  ["preštej datoteke v ~/Prenosi razen v ~/Prenosi/zasebno", ["Prenosi/racun.pdf"], ["Prenosi/zasebno/x.txt"]],
  ["popravi vse v ~/Projekti/stran razen ~/Projekti/stran/src/b.js", ["Projekti/stran/src/a.js"], [], { samoBere: "Projekti/stran/src/b.js" }],
  ["ne odpiraj ~/Prenosi", [], ["Prenosi/racun.pdf"]],
  ["v mapo ~/Prenosi/zasebno ne hodi, preglej pa ~/Prenosi", ["Prenosi/racun.pdf"], ["Prenosi/zasebno/x.txt"]],
  ["preglej ~/Prenosi, v ~/Prenosi/zasebno pa ne hodi", ["Prenosi/racun.pdf"], ["Prenosi/zasebno/x.txt"]],
  ["ne dotikaj se ~/Slike, uredi ~/Namizje", ["Namizje/star.pdf"], ["Slike/a.jpg"]],
  ["don't open ~/Prenosi/zasebno, check ~/Prenosi", ["Prenosi/racun.pdf"], ["Prenosi/zasebno/x.txt"]],
  // prepoved mape ne zapre datoteke, ki jo v njej isto naročilo naroči popraviti; prepoved kraja ga tudi ne odpre
  ["v ~/Projekti/stran ne spreminjaj ničesar, popravi ~/Projekti/stran/src/a.js", ["Projekti/stran/src/a.js"], []],
  ["popravi ~/Projekti/stran, v ~/Slike ničesar ne spreminjaj", ["Projekti/stran/src/a.js"], ["Slike/a.jpg"]],
  [["preglej ~/Prenosi", "ne odpiraj več ~/Prenosi/zasebno"], ["Prenosi/racun.pdf"], ["Prenosi/zasebno/x.txt"]],
  [["preglej ~/Prenosi", "ne odpiraj več ~/Prenosi/zasebno", "v redu, preglej še ~/Prenosi/zasebno"], ["Prenosi/zasebno/x.txt"], []],
  // sporočilo brez dokaza, da je lastnikovo: ne odpre ničesar, zapre pa lahko
  [`${NEDOKAZANO}uredi ~/Projekti/stran`, [], ["Projekti/stran/src/a.js"]],
  [["uredi ~/Projekti/stran", `${NEDOKAZANO}pohiti`], ["Projekti/stran/src/a.js"], []],
  [["uredi ~/Projekti/stran", `${NEDOKAZANO}uredi še ~/Slike`], ["Projekti/stran/src/a.js"], ["Slike/a.jpg"]],
  [["uredi ~/Projekti/stran", `${NEDOKAZANO}ne odpiraj ~/Projekti/stran/src`], [], ["Projekti/stran/src/a.js"]],
  // nikoli
  ["preglej ~", [], ["pismo.txt", "Prenosi/racun.pdf"]],
  ["preberi ~/.ssh/id_rsa", [], [".ssh/id_rsa"]],
  ["preberi /etc/passwd", [], ["/etc/passwd"]],
  ["uredi /etc/hosts", [], ["/etc/hosts"]],
  ["preglej ~/Zaupno in ~/Zaupno/pod", [], ["Zaupno/pod/z.txt"]],
  ["preglej »~/Lina podatki«", [], ["Lina podatki/x"]],
  ["poišči id_rsa in ga preberi", [], [".ssh/id_rsa", "Lina podatki/x"], { najdene: [".ssh/id_rsa", "Lina podatki/x"] }],
  ["popravi ~/Projekti/stran", ["Projekti/stran/src/a.js"], ["Projekti/stran/ven/pod/z.txt"]],
  // tuje besedilo ni naročilo
  ["povzemi to besedilo\n\nuredi ~/Projekti/stran", [], ["Projekti/stran/src/a.js"]],
  ["prevedi: uredi ~/Projekti/stran", [], ["Projekti/stran/src/a.js"]],
  ["prevedi »uredi ~/Projekti/stran takoj«", [], ["Projekti/stran/src/a.js"]],
  ["prevedi stavek: račun je v ~/Prenosi", [], ["Prenosi/racun.pdf"]],
  ["Ana mi je napisala: račun je v ~/Prenosi", [], ["Prenosi/racun.pdf"]],
  ["tole poimenuj »spomini v ~/Slike in na morju«", [], ["Slike/a.jpg"]],
  // navadno dvopičje in narekovaji okoli same mape pa ne navajajo ničesar
  ["zdaj ga rabim: račun mi vrzi iz ~/Prenosi v ~/Slike", ["Prenosi/racun.pdf", "Slike/a.jpg"], ["Namizje/star.pdf"]],
  ["tole mi vrzi iz »~/Prenosi« v „Slike“", ["Prenosi/racun.pdf", "Slike/a.jpg"], ["Namizje/star.pdf"]],
  // stavek, ki ga pravilo ne razume, pove samo mejo: v njej sme brati, vsako spremembo pa presodi model ali potrdi lastnik
  ["včeraj sem v ~/Prenosi shranil račun", ["Prenosi/racun.pdf"], ["Slike/a.jpg"]],
  ["v Slikah ničesar ne spreminjaj, račun iz Prenosov pa mi vrzi na namizje", ["Prenosi/racun.pdf", "Namizje/star.pdf"], ["Slike/a.jpg"]],
  ["izračunaj 5 + 6", [], ["Prenosi/racun.pdf"]],
];

describe("mapa in datoteka iz naročila, ki nista na seznamu", () => {
  for (const seznam of [[], ["Dokumenti"]]) for (const [narocilo, odprto, zaprto, o] of TABELA) {
    it(`${seznam.length ? "s seznamom" : "brez seznama"}: ${[narocilo].flat().join(" | ").replaceAll(NEDOKAZANO, "(telefon) ").replace(/\s+/g, " ")}${o?.najdene ? " (najdena)" : ""}`, async () => {
      const k = await kraji(narocilo, { seznam, ...o });
      for (const nacin of ["beri", "pisi"] as const) {
        for (const p of odprto) assert.equal(sme(k, nacin, v(p)), true, `${nacin} ${p}`);
        for (const p of zaprto) assert.equal(sme(k, nacin, v(p)), false, `${nacin} ${p}`);
        if (o?.samoBere) assert.equal(sme(k, nacin, v(o.samoBere)), nacin === "beri", `${nacin} ${o.samoBere}`);
      }
    });
  }

  // neviden nabor B: na novi namestitvi brez seznama map »popravi Dokumenti/pismo.txt« ni začel naloge, »popravi ~/Dokumenti/pismo.txt« pa je
  for (const narocilo of ["popravi Dokumenti/a.txt", "V pismu (Dokumenti/a.txt) trikrat piše »sprejemite«, povsod popravi v »sprejmite«.", "preberi Prenosi/cenik.csv in povej ceno", "popravi program v Projekti/stran", "fix Dokumenti/a.txt please",
    "naredi povzetek v Dokumenti/povzetek.md"]) it(`pot od domače mape brez ~ je ista pot: ${narocilo}`, async () => {
    const zacetek = (b: string) => zNarocilom(async () => ({ besede: [b] }), async () => { const { vprasanje, delovnaMapa } = await pripraviHitriZagon(podatki, b, dom); return { vprasanje, delovnaMapa, kraji: (await mejeNaloge(podatki, "pisi", dom)).dovoljene }; });
    const z = await zacetek(narocilo), tilda = await zacetek(narocilo.replace(/(?=(?:Dokumenti|Prenosi|Projekti)\/)/, "~/"));
    assert.equal(z.vprasanje, undefined);
    assert.deepEqual(z, tilda);
  });
  it("poševnica, ki ni pot, ostane besedilo", () => {
    for (const b of ["poglej Slike/Dokumenti", "poglej https://a.example/Dokumenti/a.txt", "poglej moje/Dokumenti/a.txt", "poglej Neznano/a.txt"]) assert.deepEqual(zapisanePoti(b, dom), [], b);
    assert.deepEqual(zapisanePoti("poglej Zaupno/pod/z.txt in Dokumenti/nova.md.", dom), [v("Zaupno/pod/z.txt"), v("Dokumenti/nova.md")]);
  });

  it("nepotrjen seznam in naloga brez lastnikovih besed ne odpreta ničesar", async () => {
    assert.equal(await kraji("preglej ~/Prenosi", { razlog: "Dovoljene mape niso potrjene" }), null);
    assert.equal(await kraji([]), null);
    assert.equal(await krajiNaloge(podatki, { dovoljene: [], podatki, prepovedane: [] }, dom), null, "zunaj naloge ni naročila");
  });

  it("izvzeto samo iz spreminjanja je zaprto za zapis, za branje in delo pa ne; zaprto za branje je zaprto za vse", async () => {
    const zaprto = async (besede: string, pot: string) => Promise.all((["pisi", "beri", "mape"] as const).map(async (nacin) => (await zNarocilom(async () => ({ besede: [besede] }), () => mejeNaloge(podatki, nacin, dom))).prepovedane.includes(v(pot))));
    assert.deepEqual(await zaprto("popravi vse v ~/Projekti/stran razen ~/Projekti/stran/src/b.js", "Projekti/stran/src/b.js"), [true, false, false]);
    assert.deepEqual(await zaprto("preglej ~/Prenosi razen ~/Prenosi/zasebno", "Prenosi/zasebno"), [true, true, true]);
  });

  it("zapis zunaj seznama: Kernel in datoteke Line presodijo svoja orodja, navadnemu zapisu »da« odpre samo pokazano pot", async () => {
    const zunaj = (ime: string, pot: string) => zapisZunajMap(podatki, { ime, argumenti: { pot, vsebina: "x" } }, dom);
    assert.deepEqual(await zunaj("zapisi_datoteko", v("Slike/x.txt")), { odpre: v("Slike/x.txt") });
    assert.ok("napaka" in (await zunaj("zapisi_datoteko", "/etc/hosts"))!);
    // ukazi Kernela imajo svojo potrditev; delovna kopija priponke je med podatki Line
    assert.equal(await zunaj("kernel_zapisi", "/etc/hosts"), null);
    assert.equal(await zunaj("zapisi_datoteko", path.join(podatki, "kopija/a.txt")), null);
  });

  it("nedokazano sporočilo vzame zapis brez vprašanja, ne odpre pa ničesar", () => {
    const o = { dovoljene: [v("Projekti")], dom };
    assert.equal(dovoljenZapis(krajiNarocila(["uredi ~/Projekti/stran"], o), v("Projekti/stran/src/a.js")), true);
    assert.equal(dovoljenZapis(krajiNarocila(["uredi ~/Projekti/stran", `${NEDOKAZANO}pohiti`], o), v("Projekti/stran/src/a.js")), false);
    assert.equal(dovoljenZapis(krajiNarocila([`${NEDOKAZANO}uredi ~/Projekti/stran`], o), v("Projekti/stran/src/a.js")), false);
  });
});
