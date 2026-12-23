// 0.2.64, merilo 20 nalog: zanka vidi dokument, zna pogledati naprej, vnos nikoli tiho ne prepise lastnikovega besedila, preklopi med svojima oknoma.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { oceniKorak, razberiKorak, ZankaZaslona, type Drevo, type ElementDrevesa, type IzvedljivKorak, type OdvisnostiZanke, type Pogled } from "./zanka-zaslona.server.ts";

const el = (id: string, vloga: string, ime: string, o: Partial<ElementDrevesa> = {}): ElementDrevesa => ({ id, vloga, ime, obseg: [10, 10, 50, 20], polje: false, ...o });
const SEZNAM = "mleko\nkruh\njabolka\n";
const xed = (vsebina = SEZNAM): Drevo => ({
  okno: "seznam.txt", kljuc: "7", pid: 70, okvir: [0, 0, 800, 600],
  elementi: [el("o", "frame", "seznam.txt", { obseg: [0, 0, 800, 600] }), el("b", "text", "", { polje: true, vecVrstic: true, besedilo: vsebina, znakov: vsebina.length, vsebina: `h${vsebina.length}` }), el("s", "push button", "Shrani", { klik: true })],
});
const KONEC = "[[korak: konec 1 | ok]]";
const dokler = async (pogoj: () => unknown, kaj = "pogoj") => {
  for (let i = 0; i < 600 && !pogoj(); i++) await new Promise((r) => setTimeout(r, 2));
  assert.ok(pogoj(), kaj);
};
function zanka(odgovori: string[], o: Partial<OdvisnostiZanke> & { drevo?: (p: Pogled | undefined) => Drevo; po?: (k: IzvedljivKorak) => void; jezik?: "sl" | "en"; nacin?: "ozadje" | "vodenje" } = {}) {
  const { drevo, po, jezik, nacin, ...ostalo } = o;
  const izvedeno: IzvedljivKorak[] = [], sporocila: string[] = [], pogledi: (Pogled | undefined)[] = [], odg = [...odgovori];
  const z = new ZankaZaslona({
    beriDrevo: async (_s, p) => (pogledi.push(p), structuredClone((drevo ?? (() => xed()))(p))),
    model: async (_s, b) => (sporocila.push(b), odg.length > 1 ? odg.shift()! : odg[0]!),
    izvedi: async (k) => (izvedeno.push(k), po?.(k), { ok: true, opis: "ok" }),
    nastavitve: async () => ({ dovoljeno: null, nacin: nacin ?? "ozadje", hitrost: "hitro", programi: {}, jezik: jezik ?? "sl" }),
    premor: async () => undefined, ...ostalo,
  });
  const vprasanje = async (razen = "") => { await dokler(() => z.stanje().vprasanje && z.stanje().zeton !== razen, `vprasanje, faza ${z.stanje().faza} ${z.stanje().izid}`); return z.stanje().vprasanje!; };
  return { z, izvedeno, sporocila, pogledi, vprasanje, zacni: () => void z.ukaz("Dopiši maslo", true) };
}
const tuje = (s: string) => s.split("<<<")[1]!;

describe("3: vnos v neprazno polje", () => {
  it("model vidi, da polje ni prazno: dolzina, zacetek in konec; prazno pove prazno; pri skriti vsebini nic", async () => {
    const dolgo = "a".repeat(200);
    const d: Drevo = { ...xed(), elementi: [...xed().elementi, el("p", "entry", "Ime", { polje: true, besedilo: "", znakov: 0 }), el("d", "text", "Dolgo", { polje: true, besedilo: dolgo, besediloDel: { od: 0, do: 200, vseh: 5000 }, znakov: 5000, konec: "zadnji stavek." }), el("g", "text", "PIN", { polje: true })] };
    const p = zanka([KONEC], { drevo: () => d });
    p.zacni();
    await p.z.tek;
    const m = tuje(p.sporocila[0]!);
    assert.match(m, /\[2\] text "".* polje \(19 znakov, vsebina »mleko⏎kruh⏎jabolka⏎«\)/);
    assert.match(m, /"Ime".* polje \(prazno\)/);
    assert.match(m, /"Dolgo".* polje \(5000 znakov, začetek »a+« … \(še 4800 znakov\), konec »zadnji stavek\.«\)/);
    assert.match(m, /"PIN".* polje \(vsebina skrita\)/);
  });
  it("»vnesi« velja samo za prazno polje; razlog modelu pove, kaj lahko naredi; »zamenjaj« polja, ki ga model ni videl celega, ni", () => {
    const d = xed();
    const o = (s: string, x: Drevo = d) => oceniKorak(razberiKorak(`[[korak: ${s}]]`)!, x, "ozadje");
    const r = o("vnesi 2 | maslo");
    assert.equal(r.vrsta, "zavrni");
    assert.match("razlog" in r ? r.razlog : "", /ni prazno \(19 znakov\).*dopisi.*zamenjaj/);
    for (const s of ["dopisi 2 | maslo", "zamenjaj 2 | maslo", "popravi 2 | kruh => žemlja"]) assert.equal(o(s).vrsta, "potrdi", s);
    assert.equal(o("vnesi 2 | maslo", xed("")).vrsta, "potrdi");
    const dolg: Drevo = { ...d, elementi: [d.elementi[0]!, { ...d.elementi[1]!, znakov: 5000, besediloDel: { od: 0, do: 19, vseh: 5000 }, konec: "x" }] };
    assert.equal(o("zamenjaj 2 | maslo", dolg).vrsta, "zavrni", "izguba besedila, ki ga model ni videl");
    assert.equal(o("dopisi 2 | maslo", dolg).vrsta, "potrdi");
    for (const s of ["popravi 2 | jabolka", "popravi 2 | => x", "popravi 2 | hruška => x"]) assert.notEqual(razberiKorak(`[[korak: ${s}]]`) && o(s).vrsta, "potrdi", s);
  });
  it("vprasanje pove, ali se dopise, popravi ali ZAMENJA, in kaj se izgubi; izvedba dobi isti nacin in dolzino", async () => {
    for (const [korak, re, en, nacin, besedilo] of [
      ["dopisi 2 | maslo", /^Na konec dopišem to besedilo \(znakov: 5\): »maslo«\. Kam: polje brez imena v oknu »seznam\.txt«, zdaj znakov: 19, konec ».*jabolka⏎«\./, /^Shall I add this text at the end/, "dopisi", "maslo"],
      ["zamenjaj 2 | samo maslo", /^ZAMENJAM vso vsebino\. Izgubi se to besedilo \(znakov: 19\): »mleko⏎kruh⏎jabolka⏎«\. Novo besedilo \(znakov: 10\): »samo maslo«\. Kje: polje brez imena v oknu »seznam\.txt«\./, /^Shall I REPLACE the whole content\? This text will be lost \(characters: 19\)/, "zamenjaj", "samo maslo"],
      ["popravi 2 | kruh => polnozrnat kruh", /^Popravim »kruh« \(znakov: 4\) v »polnozrnat kruh« \(znakov: 15\)\. Kje: polje brez imena v oknu »seznam\.txt«\./, /^Shall I change "kruh" \(characters: 4\) to "polnozrnat kruh" \(characters: 15\)/, "popravi", "polnozrnat kruh"],
    ] as const) {
      const p = zanka([`[[korak: ${korak}]]`, KONEC]);
      p.zacni();
      const v = await p.vprasanje();
      assert.match(v.besedilo, re);
      assert.equal(p.izvedeno.length, 0);
      p.z.odgovor("dovoli", v.zeton);
      await p.z.tek;
      const k = p.izvedeno[0]!;
      assert.ok(k.vrsta === "vnesi" && k.nacin === nacin && k.besedilo === besedilo && k.element.znakov === 19, JSON.stringify(k));
      const e = zanka([`[[korak: ${korak}]]`], { jezik: "en" });
      e.zacni();
      assert.match((await e.vprasanje()).besedilo, en);
      e.z.ustavi();
    }
  });
  it("»⏎«, kot model vidi konec vrstice, je v koraku nova vrstica (popravek cez vrstico, vnos vec vrstic)", () => {
    assert.deepEqual(razberiKorak("[[korak: popravi 2 | mleko⏎kruh => mleko⏎žemlja]]"), { vrsta: "vnesi", st: 2, besedilo: "mleko\nžemlja", nacin: "popravi", staro: "mleko\nkruh" });
    assert.deepEqual(razberiKorak("[[korak: vnesi 2 | a⏎b]]"), { vrsta: "vnesi", st: 2, besedilo: "a\nb" });
    assert.equal(oceniKorak(razberiKorak("[[korak: popravi 2 | mleko⏎kruh => x]]")!, xed(), "ozadje").vrsta, "potrdi");
  });
  it("dopis v vecvrsticno besedilo brez konca vrstice gre v novo vrstico; v enovrsticno polje ne", async () => {
    assert.deepEqual(razberiKorak("[[korak: dopisi 2 |  in novo ]]"), { vrsta: "vnesi", st: 2, besedilo: " in novo", nacin: "dopisi" }, "za locilom en presledek; drugi je del besedila (sicer »staroin novo«)");
    for (const [vecVrstic, pricakovano] of [[true, "\nmaslo"], [undefined, "maslo"]] as const) {
      const d = xed("mleko");
      d.elementi[1] = { ...d.elementi[1]!, vecVrstic };
      if (!vecVrstic) delete d.elementi[1]!.vecVrstic;
      const p = zanka(["[[korak: dopisi 2 | maslo]]", KONEC], { drevo: () => d });
      p.zacni();
      p.z.odgovor("dovoli", (await p.vprasanje()).zeton);
      await p.z.tek;
      assert.ok(p.izvedeno[0]?.vrsta === "vnesi" && p.izvedeno[0].besedilo === pricakovano, JSON.stringify(p.izvedeno));
    }
  });
  it("celica preglednice: samo golo stevilo, besedilo in formula zavrnjena pred vprasanjem; polna celica samo z zamenjaj", async () => {
    const c = (ime: string, b: string, celica: "stevilo" | "nic" = "stevilo") => el(ime, "table cell", ime, { polje: true, besedilo: b, znakov: b.length, celica, dok: true });
    const d: Drevo = { ...xed(), okno: "stroski.ods", elementi: [xed().elementi[0]!, c("B4", "33,3"), c("B5", ""), c("C1", "", "nic")] };
    const o = (s: string) => oceniKorak(razberiKorak(`[[korak: ${s}]]`)!, d, "ozadje").vrsta;
    for (const s of ["vnesi 3 | 172", "vnesi 3 | -1.684,35", "vnesi 3 | 12.5", "zamenjaj 2 | 34"]) assert.equal(o(s), "potrdi", s);
    for (const s of ["vnesi 3 | =SUM(B2:B4)", "vnesi 3 | Skupaj", "vnesi 3 | 12. 3. 2026", "vnesi 2 | 34", "dopisi 2 | 3", "vnesi 4 | 1"]) assert.equal(o(s), "zavrni", s);
    const p = zanka(["[[korak: vnesi 3 | 172]]", KONEC], { drevo: () => d });
    p.zacni();
    assert.match((await p.vprasanje()).besedilo, /^Vpišem v celico »B5« v oknu »stroski\.ods« to besedilo \(znakov: 3\): »172«/);
    assert.match(tuje(p.sporocila[0]!), /\[3\] table cell "B5".* polje \(prazno, sprejme samo število\)/);
    p.z.ustavi();
  });
  it("polje z isto vsebino, ki se med vprasanjem premakne, ostane isto; prazno polje in klik ne", async () => {
    for (const [korak, vsebina, izvedb] of [["dopisi 2 | maslo", SEZNAM, 1], ["vnesi 2 | maslo", "", 0], ["klik 3", SEZNAM, 0], ["klik 2", SEZNAM, 0]] as const) {
      let y = 10;
      const p = zanka([`[[korak: ${korak}]]`, KONEC], { drevo: () => ({ ...xed(vsebina), elementi: xed(vsebina).elementi.map((e, i) => (i ? { ...e, klik: true, obseg: [10, y, 50, 20] as [number, number, number, number] } : e)) }) });
      p.zacni();
      const { zeton } = await p.vprasanje();
      y = 37;
      p.z.odgovor("dovoli", zeton);
      await p.z.tek;
      assert.equal(p.izvedeno.length, izvedb, korak);
    }
  });
  it("prazna celica, ki se med vprasanjem premakne, je ista celica (naslov); ce jo je medtem kdo izpolnil, vnosa ni", async () => {
    for (const [potem, izvedb] of [["", 1], ["5", 0]] as const) {
      let b = "", y = 246;
      const drevo = (): Drevo => ({ ...xed(), elementi: [xed().elementi[0]!, el("c", "table cell", "B5", { obseg: [115, y, 82, 17], polje: true, besedilo: b, znakov: b.length, vsebina: `h${b}`, celica: "stevilo", dok: true })] });
      const p = zanka(["[[korak: vnesi 2 | 172]]", KONEC], { drevo });
      p.zacni();
      const { zeton } = await p.vprasanje();
      [b, y] = [potem, 273];
      p.z.odgovor("dovoli", zeton);
      await p.z.tek;
      assert.equal(p.izvedeno.length, izvedb, potem);
    }
  });
  it("vsebina polja se med vprasanjem spremeni: vnosa ni", async () => {
    let v = SEZNAM;
    const p = zanka(["[[korak: zamenjaj 2 | x]]", KONEC], { drevo: () => xed(v) });
    p.zacni();
    const { zeton } = await p.vprasanje();
    v = "lastnik je medtem pisal";
    p.z.odgovor("dovoli", zeton);
    await p.z.tek;
    assert.equal(p.izvedeno.length, 0);
  });
});

describe("vsebina okna za model: skrivnosti in meja", () => {
  it("polja z zakrito skrivnostjo model ne zamenja (izgubil bi, cesar ni videl) in oznake ne vpise; prava vrednost do zanke ne pride (zanka-veriga-0264.test.ts)", () => {
    const d = xed("banka\ngeslo: [GESLO]\nkonec");
    d.elementi[1]!.zakrito = "odtis";
    const o = (k: string) => oceniKorak(razberiKorak(`[[korak: ${k}]]`)!, d, "ozadje").vrsta;
    assert.equal(o("popravi 2 | banka => hranilnica"), "potrdi");
    assert.equal(o("zamenjaj 2 | x"), "zavrni");
    for (const b of ["[GESLO]", "a [zakrito] b", "PIN: 4821", "4111 1111 1111 1111"]) assert.equal(oceniKorak({ vrsta: "vnesi", st: 2, besedilo: b, nacin: "dopisi" }, d, "ozadje").vrsta, "zavrni", b);
  });
  it("dolg dokument ostane v meji vhoda modela, seznam je zaprt z >>>; polja, ki ga model ne vidi celega, ne more zamenjati", async () => {
    const odst = Array.from({ length: 200 }, (_, i) => el(`o${i}`, "paragraph", "", { polje: true, besedilo: `${i} `.padEnd(200, "besedilo "), znakov: 200, dok: true }));
    const d: Drevo = { ...xed(), elementi: [xed().elementi[0]!, ...odst] };
    const p = zanka([KONEC], { drevo: () => d });
    p.zacni();
    await p.z.tek;
    assert.ok(p.sporocila[0]!.length < 23_000, String(p.sporocila[0]!.length));
    assert.match(p.sporocila[0]!, />>>$/);
    assert.match(p.sporocila[0]!, /\[2\] paragraph "".* polje \(200 znakov, začetek »0 besedilo[^«]*« … \(še 160 znakov\)/);
    assert.equal(oceniKorak(razberiKorak("[[korak: zamenjaj 2 | x]]")!, d, "ozadje").vrsta, "zavrni");
    const dolga = zanka([KONEC], { drevo: () => ({ ...xed(), elementi: [xed().elementi[0]!, ...Array.from({ length: 150 }, (_, i) => el(`g${i}`, "push button", `${i} `.padEnd(119, "ime "), { klik: true }))] }) });
    dolga.zacni();
    await dolga.z.tek;
    assert.ok(dolga.sporocila[0]!.length < 20_000, String(dolga.sporocila[0]!.length));
    assert.match(dolga.sporocila[0]!, /Seznam elementov ni popoln.*>>>$/s);
    const eno: Drevo = { ...xed(), elementi: [xed().elementi[0]!, el("b", "text", "", { polje: true, besedilo: "b".repeat(3000), znakov: 3000 })] };
    const q = zanka([KONEC], { drevo: () => eno });
    q.zacni();
    await q.z.tek;
    assert.match(q.sporocila[0]!, /vsebina »b{3000}«/, "element, v katerega je pogledal, vidi cel");
    assert.equal(oceniKorak(razberiKorak("[[korak: zamenjaj 2 | x]]")!, eno, "ozadje").vrsta, "potrdi");
  });
});

describe("1: pogled naprej", () => {
  const veliko = (): Drevo => ({ ...xed(), elementi: [...xed().elementi, ...Array.from({ length: 200 }, (_, i) => el(`g${i}`, "push button", `Gumb ${i}`, { klik: true }))] });
  it("seznam, ki ni popoln, pove, kako pogledati naprej", async () => {
    const p = zanka([KONEC], { drevo: veliko });
    p.zacni();
    await p.z.tek;
    const nase = p.sporocila[0]!.split("<<<")[0]!;
    assert.match(nase, /ni popoln.*\[\[korak: isci <napis>\]\].*\[\[korak: poglej <številka>\]\]/s);
  });
  it("isci in poglej sta branje: brez vprasanja in dejanja; naslednji koraki in ponovno branje veljajo za isti pogled, po dejanju spet celo okno", async () => {
    const najdeno: Drevo = { ...xed(), elementi: [xed().elementi[0]!, el("m", "menu item", "Shrani kot", { klik: true, skrito: true })] };
    const p = zanka(["[[korak: isci Shrani]]", "[[korak: klik 2]]", KONEC], { drevo: (x) => (x?.isci === "Shrani" ? najdeno : xed()) });
    p.zacni();
    const v = await p.vprasanje();
    assert.match(v.besedilo, /»Shrani kot«/);
    assert.match(p.sporocila[1]!.split("<<<")[0]!, /zadetki iskanja/);
    const q = zanka(["[[korak: isci Shrani]]", "[[korak: klik 99]]", KONEC], { drevo: (x) => (x?.isci === "Shrani" ? najdeno : xed()) });
    q.zacni();
    await q.z.tek;
    assert.match(q.sporocila[2]!.split("<<<")[0]!, /Na seznamu niso vsi elementi okna, ampak zadetki iskanja/, "tudi po zavrnjenem koraku");
    assert.match(tuje(p.sporocila[1]!), /"Shrani kot".*v zaprtem meniju/);
    p.z.odgovor("dovoli", v.zeton);
    await p.z.tek;
    assert.deepEqual(p.izvedeno.map((k) => k.vrsta), ["klik"]);
    assert.deepEqual(p.pogledi.map((x) => x?.isci ?? ""), ["", "Shrani", "Shrani", "", ""], "branje, iskanje, ponovna preverba po »Dovoli«, nato celo okno");
    const d = zanka(["[[korak: poglej 2]]", "[[korak: poglej vse]]", KONEC]);
    d.zacni();
    await d.z.tek;
    assert.deepEqual(d.pogledi.map((x) => x?.del ?? ""), ["", "b", "", ""]);
    assert.equal(d.z.stanje().faza, "ustavljeno", "branje ni dejanje");
  });
  it("izbira v zaprtem meniju: vprasanje pove, da je na zaslonu ni videti (sl, en); v nacrt klikov ne sme", async () => {
    const meni = (ime: string) => el(ime, "menu item", ime, { obseg: null, klik: true, skrito: true });
    const d: Drevo = { ...xed(), elementi: [xed().elementi[0]!, meni("Natisni"), meni("Zapri")] };
    for (const [jezik, re] of [["sl", /izbiro menija »Natisni« \(v zaprtem meniju, na zaslonu je ne vidiš\)/], ["en", /menu item "Natisni" \(in a closed menu, not visible on the screen\)/]] as const) {
      const p = zanka(["[[korak: klik 2]]"], { drevo: () => d, jezik });
      p.zacni();
      assert.match((await p.vprasanje()).besedilo, re);
      p.z.ustavi();
    }
    const n = zanka(["[[korak: kliki 2, 3]]", KONEC], { drevo: () => d });
    n.zacni();
    assert.match((await n.vprasanje()).besedilo, /^Kliknem izbiro menija »Natisni«/, "samo prvi klik, posebej; ne »Kliknem po vrsti«");
    n.z.ustavi();
  });
  it("dela okna, v katerega je pogledal, ni vec: vidi spet celo okno, naloga se ne konca; nov cilj zacne s celim oknom", async () => {
    const p = zanka(["[[korak: poglej 2]]", KONEC], { drevo: (x) => (x?.del ? ("element ne obstaja" as unknown as Drevo) : xed()) });
    p.zacni();
    await p.z.tek;
    assert.match(p.z.stanje().izid, /Nisem izvedla nobenega dejanja/, "naloga tece naprej do modelovega konca");
    assert.doesNotMatch(p.sporocila.at(-1)!, /samo del okna/);
    const n = zanka(["[[korak: isci Shrani]]", "[[korak: klik 3]]", KONEC], { nacin: "vodenje" });
    n.zacni();
    const v = await n.vprasanje();
    n.z.ukaz("Nekaj drugega", true);
    await dokler(() => n.sporocila.at(-1)?.includes("Nekaj drugega"), "nov cilj");
    assert.doesNotMatch(n.sporocila.at(-1)!, /zadetki iskanja/);
    assert.equal(n.pogledi.at(-1), undefined);
    assert.ok(v.zeton);
    n.z.ustavi();
  });
  it("neveljavni pogledi so napaka modela, neznan element zavrnjen", async () => {
    for (const s of ["isci", "isci  ", "poglej", "poglej x", "poglej 0"]) assert.equal(razberiKorak(`[[korak: ${s}]]`), null, s);
    const p = zanka(["[[korak: poglej 99]]", KONEC]);
    p.zacni();
    await p.z.tek;
    assert.match(p.sporocila[1]!, /elementa 99 ni/);
  });
});

describe("drugo okno na Lininem zaslonu", () => {
  const OKNA = [{ kljuc: "9", naslov: "Sledenje naročilu – Firefox" }];
  it("model vidi druga okna (nezaupno), preklop je brez vprasanja; neznano okno in »Vodenje« ne", async () => {
    let v9 = false;
    const drevo = (): Drevo => (v9 ? { ...xed(), okno: "Sledenje", kljuc: "9" } : { ...xed(), okna: OKNA });
    const p = zanka(["[[korak: okno 1]]", KONEC], { drevo, po: () => void (v9 = true) });
    p.zacni();
    await p.z.tek;
    assert.match(tuje(p.sporocila[0]!), /Druga okna: 1\. »Sledenje naročilu – Firefox«/);
    assert.deepEqual(p.izvedeno, [{ vrsta: "okno", ...OKNA[0]! }]);
    assert.equal(p.z.stanje().faza, "ustavljeno", "preklop okna sam ni opravljena naloga");
    assert.equal(oceniKorak({ vrsta: "okno", st: 3 }, { ...xed(), okna: OKNA }, "ozadje").vrsta, "zavrni");
    let naslov = "Prenos 1 %", branj = 0;
    const klik = zanka(["[[korak: klik 3]]", KONEC], { drevo: () => ({ ...xed(), okna: [{ kljuc: "9", naslov: naslov + ++branj }] }) });
    klik.zacni();
    const { zeton } = await klik.vprasanje();
    naslov = "Prenos 2 %";
    klik.z.odgovor("dovoli", zeton);
    await klik.z.tek;
    assert.equal(klik.izvedeno.length, 1, "sprememba naslova drugega okna potrditve ne razveljavi");
    assert.match(klik.sporocila[1]!, /po kliku ni vidne spremembe/, "in ni ucinek klika v tem oknu");
    const n = zanka(["[[korak: okno 3]]", KONEC], { drevo });
    n.zacni();
    await n.z.tek;
    assert.equal(n.izvedeno.length, 0);
    v9 = false;
    const vod = zanka(["[[korak: okno 1]]"], { drevo, nacin: "vodenje" });
    vod.zacni();
    assert.match((await vod.vprasanje()).besedilo, /okno »Sledenje naročilu – Firefox«/);
    vod.z.ustavi();
  });
});

describe("5: koledar in 1: okno, ki ga ni mogoce brati", () => {
  it("»odpri koledar«: jasen konec, nic se ne zazene; pot je pogovor", async () => {
    const p = zanka(["[[korak: odpri koledar]]"], { nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi: { koledar: "gnome-calendar" } }) });
    p.zacni();
    await p.z.tek;
    assert.equal(p.izvedeno.length, 0);
    assert.equal(p.z.stanje().faza, "ustavljeno");
    assert.match(p.z.stanje().izid, /Koledarja na mojem zaslonu ni.*v pogovoru/);
  });
  it("odprto okno koledarja: zanka ne ugiba, ampak pove isto", async () => {
    const p = zanka([KONEC], { drevo: () => ({ ...xed(), okno: "Koledar", razred: "gnome-calendar" }) });
    p.zacni();
    await p.z.tek;
    assert.match(p.z.stanje().izid, /Koledarja na mojem zaslonu ni/);
    assert.equal(p.sporocila.length, 0);
  });
  // 0.2.64: med odpiranjem dokumenta se naslov okna in drevo dostopnosti za hip razideta; okno LibreOffice je na zaslonu pred svojim drevesom
  const office = (): Drevo => ({ okno: "dopis.odt – LibreOffice Writer", kljuc: "7", razred: "libreoffice-writer", elementi: [], brezDrevesa: true, okvir: [0, 0, 800, 600] });
  const NI = "Zavrnjeno: okna s tem naslovom ni v drevesu dostopnosti.";
  for (const [kaj, ni, faza, izid, mcp] of [
    ["okno LibreOffice brez drevesa", office, "ustavljeno", /^Okna programa LibreOffice na svojem zaslonu nisem mogla prebrati\. .*v pogovoru.*na tvojem zaslonu/, "Okna LibreOffice na svojem zaslonu Lina ni mogla prebrati; dokument ureja v pogovoru."],
    ["okno, ki ga ni mogoce brati", () => NI, "ustavljeno", new RegExp(`^${NI}$`), undefined],
  ] as const) it(`${kaj}: za hip ne moti; po treh cakanjih pove razlog, brez modela, slike in vprasanja`, async () => {
    for (const [koliko, premorov] of [[3, 3], [Infinity, 3]] as const) {
      let n = 0, slik = 0;
      const premori: number[] = [];
      const p = zanka(["[[korak: cakam | x]]"], { beriDrevo: async () => (n++ < koliko ? ni() : xed()), premor: async (ms) => void premori.push(ms), slika: { pripravi: async () => (slik++, null), tocka: async () => null, enaka: async () => false } });
      p.zacni();
      if (koliko === 3) {
        assert.match((await p.vprasanje()).besedilo, /Potrebujem tebe/, "naloga tece naprej");
        assert.equal(p.sporocila.length, 1);
        p.z.ustavi();
      } else {
        await p.z.tek;
        assert.equal(p.z.stanje().faza, faza);
        assert.match(p.z.stanje().izid, izid);
        if (mcp) assert.equal(p.z.stanjeZaMcp().izid, mcp);
        assert.equal(p.sporocila.length, 0);
      }
      assert.deepEqual([premori, slik, p.izvedeno.length], [Array(premorov).fill(1000), 0, 0]);
    }
  });
  it("branje, ki veckrat vmes uspe, se ne sesteva: stejejo samo zaporedna neuspela", async () => {
    let n = 0;
    const p = zanka(["[[korak: klik 4]]"], { beriDrevo: async () => (n++ % 4 ? NI : { ...xed(), elementi: [...xed().elementi, el("d", "scroll bar", "Pomik", { klik: true }), el("v", "label", `Vrstica ${n}`)] }), premor: async () => undefined });
    p.zacni();
    await dokler(() => p.izvedeno.length >= 5 || p.z.stanje().faza === "ustavljeno");
    assert.ok(p.izvedeno.length >= 5, p.z.stanje().izid);
    p.z.ustavi();
  });
  for (const [cilj, programi, klicev] of [["v odprtem dopisu popravi Novak v Kovač in shrani", {}, 0], ["klikni Naprej", {}, 0], ["preveri pošto", { posta: "thunderbird" }, 1]] as const) it(`prazen Linin zaslon (»${cilj}«): pove, da ni okna; klicev modela ${klicev}`, async () => {
    const premori: number[] = [];
    const p = zanka([KONEC], { drevo: () => ({ okno: "", kljuc: "", elementi: [] }), premor: async (ms) => void premori.push(ms), nastavitve: async () => ({ dovoljeno: null, nacin: "ozadje", hitrost: "hitro", programi }) });
    p.z.ukaz(cilj, true);
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno");
    assert.match(p.z.stanje().izid, /^Na mojem zaslonu ni odprto nobeno okno/);
    assert.deepEqual([p.sporocila.length, premori], [klicev, [1000, 1000, 1000]], "na okno, ki se odpira, kratko pocaka");
  });
  it("okno, ki se odpre med cakanjem: naloga tece naprej", async () => {
    let n = 0;
    const p = zanka(["[[korak: cakam | x]]"], { drevo: () => (++n < 3 ? { okno: "", kljuc: "", elementi: [] } : xed()), premor: async () => undefined });
    p.zacni();
    assert.match((await p.vprasanje()).besedilo, /Potrebujem tebe/);
    assert.equal(p.sporocila.length, 1);
    p.z.ustavi();
  });

});

// vodja 22. 12. 2026: »datoteka, ki jo je lastnik izrecno naročil prenesti v Prejeto, mora po koncu naloge priti tja (največ ena potrditev, nikoli čez obstoječo)«
describe("prenos v lastnikovo mapo za prenose", () => {
  const MAPA = "/dom/Prejeto", RACUN = { rel: "Downloads/racun-november.pdf", bajtov: 12_300, ino: "1", ctimeNs: "2" };
  const stran: Drevo = { okno: "Moji računi", kljuc: "7", pid: 70, okvir: [0, 0, 800, 600], elementi: [el("o", "frame", "Moji računi", { obseg: [0, 0, 800, 600] }), el("p", "link", "Račun november 2026", { klik: true, dok: true })] };
  function prenos(o: { cilj?: string; odgovori?: string[]; stanja?: { datoteke: (typeof RACUN)[]; tece: boolean }[]; mapa?: string | null; shrani?: { shranjene: string[]; napake: string[] }; jezik?: "sl" | "en"; dovoljenje?: OdvisnostiZanke["dovoljenje"] } = {}) {
    const s = { shranjeno: [] as unknown[], branj: 0, koncano: 0, signal: null as AbortSignal | null }, stanja = o.stanja ?? [{ datoteke: [RACUN], tece: false }];
    const p = zanka(o.odgovori ?? ["[[korak: klik 2]]", "[[korak: konec 2 | Račun za november je prenesen.]]"], {
      drevo: () => stran, jezik: o.jezik, ...(o.dovoljenje ? { dovoljenje: o.dovoljenje } : {}), datoteke: {
        predlog: async () => ({ napaka: "ni" }), dovoli: async () => ({ napaka: "ni" }), shrani: async () => ({ shranjene: [], spori: [], napake: [], izbrisane: [] }),
        prenosi: async () => stanja[Math.min(s.branj++, stanja.length - 1)]!, mapaPrenosov: async () => (o.mapa === undefined ? MAPA : o.mapa),
        shraniPrenose: async (x, m, signal) => (s.shranjeno.push([m, x.map((y) => y.rel)]), (s.signal = signal), o.shrani ?? { shranjene: [`${m}/racun-november.pdf`], napake: [] }),
        koncaj: async () => (s.koncano++, ""),
      },
    });
    p.z.ukaz(o.cilj ?? "s te strani shrani račun za november v Prejeto", true);
    return { ...p, s };
  }
  const reci = async (p: ReturnType<typeof prenos>, v: "dovoli" | "zavrni", razen = "") => { const x = await p.vprasanje(razen); assert.equal(p.z.odgovor(v, x.zeton), true); return x; };
  for (const jezik of ["sl", "en"] as const) it(`klik, nato eno vprasanje z imenom, velikostjo in mapo; prenesena datoteka je dokaz konca (${jezik})`, async () => {
    const p = prenos({ jezik });
    const klik = await reci(p, "dovoli");
    const v = await reci(p, "dovoli", klik.zeton);
    assert.equal(v.besedilo, jezik === "sl" ? "Shranim v mapo »/dom/Prejeto«, kar je program prenesel: racun-november.pdf (12 KB)? Obstoječih datotek ne prepišem." : 'Shall I save to the folder "/dom/Prejeto" what the program downloaded: racun-november.pdf (12 KB)? I never overwrite existing files.');
    assert.deepEqual(v.moznosti, ["dovoli", "zavrni"]);
    await p.z.tek;
    assert.deepEqual(p.s.shranjeno, [[MAPA, [RACUN.rel]]]);
    assert.equal(p.z.stanje().faza, "koncano", p.z.stanje().izid);
    assert.match(p.z.stanje().izid, jezik === "sl" ? /^Račun za november je prenesen\. Shranjeno: \/dom\/Prejeto\/racun-november\.pdf\.$/ : / Saved: \/dom\/Prejeto\/racun-november\.pdf\.$/);
    assert.match(p.z.stanje().potek.at(-1)!, /dokaz konca: prenesena datoteka racun-november\.pdf \(12 KB\)/);
  });
  // lastnik 22. 12. 2026: »ni potrebno posebej dovoljenje« za to, kar narocilo pricakuje
  it("ena obicajna datoteka v povedano mapo je brez vprasanja in v dogodkih; vec datotek, drugo ime, prepoved in dopolnilo med delom vprasajo", async () => {
    const dovoljenje = (narocilo: readonly string[]) => ({ omejeno: narocilo.includes("prej me vprašaj"), zapis: () => false, prenos: (pot: string) => pot === `${MAPA}/racun-november.pdf` });
    const p = prenos({ dovoljenje });
    await reci(p, "dovoli");
    await p.z.tek;
    assert.deepEqual([p.z.stanje().faza, p.s.shranjeno], ["koncano", [[MAPA, [RACUN.rel]]]], p.z.stanje().izid);
    assert.match(p.z.stanje().izid, /Shranjeno: \/dom\/Prejeto\/racun-november\.pdf\.$/);
    assert.ok(p.z.stanje().potek.some((x) => /racun-november\.pdf/.test(x) && /naročil/i.test(x)), p.z.stanje().potek.join("\n"));
    for (const [kaj, o] of [
      ["dve datoteki", { stanja: [{ datoteke: [RACUN, { ...RACUN, rel: "Downloads/drugo.pdf", ino: "3" }], tece: false }] }], ["drugo ime", { stanja: [{ datoteke: [{ ...RACUN, rel: "Downloads/racun.exe" }], tece: false }] }],
      ["prepoved", { cilj: "shrani račun v Prejeto, prej me vprašaj", dovoljenje: (n: readonly string[]) => ({ ...dovoljenje(n), omejeno: true }) }],
    ] as const) {
      const x = prenos({ dovoljenje, ...(o as Parameters<typeof prenos>[0]) });
      const k = await reci(x, "dovoli");
      assert.match((await x.vprasanje(k.zeton)).besedilo, /^Shranim v mapo/, kaj);
      x.z.ustavi();
      await x.z.tek;
      assert.equal(x.s.shranjeno.length, 0, kaj);
    }
  });
  it("»Ustavi« ali dopolnilo med branjem dovoljenja: s starim dovoljenjem se ne shrani nic", async () => {
    for (const vmes of ["ustavi", "dopolni"] as const) {
      let p!: ReturnType<typeof prenos>, enkrat = true;
      p = prenos({ dovoljenje: async (narocilo) => {
        if (p.s.branj && enkrat) (enkrat = false), vmes === "ustavi" ? p.z.ustavi() : p.z.dopolni("prej me vprašaj");
        return { omejeno: narocilo.includes("prej me vprašaj"), zapis: () => false, prenos: () => true };
      } });
      const k = await reci(p, "dovoli");
      if (vmes === "dopolni") assert.match((await p.vprasanje(k.zeton)).besedilo, /./), p.z.ustavi();
      await p.z.tek;
      assert.deepEqual([enkrat, p.s.shranjeno, p.z.stanje().faza], [false, [], "ustavljeno"], vmes);
    }
  });
  // pregled 22. 12. 2026 (peskovnik 4): ime v vprasanju je natanko ime, pod katerim gre datoteka v mapo
  it("ime datoteke v vprasanju je nespremenjeno: narekovaji in oklepaji ostanejo, nevidni znaki so vidni, odrezano je oznaceno", async () => {
    for (const [ime, prikazano] of [["»letno« [2026] poročilo.pdf", "»letno« [2026] poročilo.pdf"], ["račun\u202efdp.exe", "račun<U+202E>fdp.exe"], [`${"x".repeat(170)}.pdf`, `${"x".repeat(159)}…`]] as const) {
      const p = prenos({ stanja: [{ datoteke: [{ ...RACUN, rel: `Downloads/${ime}` }], tece: false }] });
      const k = await reci(p, "dovoli");
      assert.ok((await p.vprasanje(k.zeton)).besedilo.includes(`kar je program prenesel: ${prikazano} (12 KB)?`), p.z.stanje().vprasanje!.besedilo);
      p.z.ustavi();
      await p.z.tek;
    }
  });
  it("»Ustavi« med shranjevanjem: signal pride do kopiranja", async () => {
    let konec!: (x: { shranjene: string[]; napake: string[] }) => void;
    const p = prenos({ shrani: new Promise((r) => (konec = r)) as never });
    const k = await reci(p, "dovoli");
    await reci(p, "dovoli", k.zeton);
    await dokler(() => p.s.signal);
    assert.equal(p.s.signal!.aborted, false);
    p.z.ustavi();
    assert.equal(p.s.signal!.aborted, true);
    konec({ shranjene: [], napake: ["racun-november.pdf"] });
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno");
  });
  it("zavrnjeno ali neuspelo shranjevanje: izid pove, da v lastnikovi mapi ni", async () => {
    for (const [odg, shrani] of [["zavrni", undefined], ["dovoli", { shranjene: [], napake: ["racun-november.pdf"] }]] as const) {
      const p = prenos(shrani ? { shrani: { shranjene: [], napake: [...shrani.napake] } } : {});
      const k = await reci(p, "dovoli");
      await reci(p, odg, k.zeton);
      await p.z.tek;
      assert.match(p.z.stanje().izid, /V tvojo mapo ni shranjeno: racun-november\.pdf\./);
      assert.doesNotMatch(p.z.stanje().izid, /Shranjeno:/);
      assert.equal(p.s.shranjeno.length, odg === "dovoli" ? 1 : 0);
    }
  });
  it("prenos v teku: pocaka; brez narocila, brez dejanja ali brez dovoljene mape ne vprasa", async () => {
    const a = prenos({ stanja: [{ datoteke: [{ ...RACUN, bajtov: 0 }], tece: true }, { datoteke: [{ ...RACUN, bajtov: 0 }], tece: true }, { datoteke: [RACUN], tece: false }] });
    const k = await reci(a, "dovoli");
    await reci(a, "dovoli", k.zeton);
    await a.z.tek;
    assert.deepEqual([a.z.stanje().faza, a.s.shranjeno.length], ["koncano", 1]);
    for (const [kaj, o, faza] of [
      ["cilj prenosa ne omeni", { cilj: "klikni račun za november" }, "ustavljeno"], ["prazna datoteka", { stanja: [{ datoteke: [{ ...RACUN, bajtov: 0 }], tece: false }] }, "ustavljeno"], ["mape ni", { mapa: null }, "koncano"],
    ] as const) {
      const p = prenos(o as Parameters<typeof prenos>[0]);
      await reci(p, "dovoli");
      await p.z.tek;
      assert.deepEqual([p.z.stanje().faza, p.s.shranjeno.length, p.s.koncano], [faza, 0, 1], kaj);
    }
    const brez = prenos({ odgovori: ["[[korak: konec 2 | Preneseno.]]"] });
    await brez.z.tek;
    assert.deepEqual([brez.z.stanje().faza, brez.s.branj], ["ustavljeno", 0], "brez Lininega dejanja prenosa ni");
  });
  it("model pravi, da ni uspelo, datoteka pa je tu: ponudi jo, naloga vseeno ni koncana", async () => {
    const p = prenos({ odgovori: ["[[korak: klik 2]]", "[[korak: konec 0 | Ne vem, ali se je preneslo.]]"] });
    const k = await reci(p, "dovoli");
    await reci(p, "dovoli", k.zeton);
    await p.z.tek;
    assert.equal(p.z.stanje().faza, "ustavljeno");
    assert.match(p.z.stanje().izid, /^Naloge nisem končala.*»Ne vem, ali se je preneslo\.«.* Shranjeno: \/dom\/Prejeto\/racun-november\.pdf\.$/);
  });
  it("nov cilj med vprasanjem: nic se ne shrani, delo tece naprej", async () => {
    const p = prenos();
    const k = await reci(p, "dovoli");
    const v = await p.vprasanje(k.zeton);
    assert.equal(p.z.dopolni("samo če je iz leta 2026"), "sprejeto");
    await p.vprasanje(v.zeton);
    assert.equal(p.s.shranjeno.length, 0);
    p.z.ustavi();
    await p.z.tek;
  });
});
